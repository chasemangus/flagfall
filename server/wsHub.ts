// Direct WebSocket link between phones and this game server.
//
// Supabase Realtime relays every message through Supabase and counts each one against the
// project's plan (100 messages/s on the free plan, for the WHOLE project). A single match blew
// through that, so snapshots and inputs were dropped or the sockets were cut: stutter and lag.
// This hub carries match traffic straight to the server instead: one hop, no message cap.
//
// Security matches the private Realtime channels it replaces:
//   - the first message must carry the player's Supabase access token; the server checks it
//     with Supabase Auth, so the user id can't be forged
//   - the user must be a person (not a bot) in the live match for that room code
//   - their team comes from the server's own state, and they only ever get that team's view
//   - inputs from the socket are validated by MatchRunner.handleInput, exactly like before

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Team } from '../src/game/types';

export interface HubMatch {
  /** The team of a PERSON in this match (undefined for bots and strangers). */
  teamOf(userId: string): Team | undefined;
  handleInput(userId: string, payload: unknown): void;
}

export interface HubOptions {
  port: number;
  /** Supabase access token -> user id, or null if it isn't valid. */
  verify(token: string): Promise<string | null>;
  /** The live match for a room code, if this server runs it. */
  findMatch(code: string): HubMatch | null;
  log?: (...a: unknown[]) => void;
  /** Skip a snapshot for a socket with more than this many bytes still unsent (a phone on a bad link). */
  maxBuffered?: number;
}

interface Conn {
  ws: WebSocket;
  team: Team;
  alive: boolean;
}

/** Room code -> user id -> socket */
type Rooms = Map<string, Map<string, Conn>>;

const HELLO_TIMEOUT_MS = 6000;
const PING_EVERY_MS = 5000;

export class WsHub {
  readonly http: Server;
  private wss: WebSocketServer;
  private rooms: Rooms = new Map();
  private pinger: ReturnType<typeof setInterval>;
  private log: (...a: unknown[]) => void;
  private maxBuffered: number;
  /** snapshots skipped because a phone couldn't keep up (for logs/tests) */
  skipped = 0;

  constructor(private opts: HubOptions) {
    this.log = opts.log ?? (() => undefined);
    this.maxBuffered = opts.maxBuffered ?? 96 * 1024;
    this.http = createServer((req: IncomingMessage, res: ServerResponse) => {
      // health check (Railway / uptime monitors); nothing else is served over plain HTTP
      res.writeHead(req.url === '/health' || req.url === '/' ? 200 : 404, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' });
      res.end(req.url === '/health' || req.url === '/' ? 'ok' : 'not found');
    });
    this.wss = new WebSocketServer({
      server: this.http,
      path: '/play',
      maxPayload: 16 * 1024, // inputs are tiny; anything big is abuse
      // Snapshots are JSON that repeats itself a lot: compressing them (keeping the dictionary between
      // messages) cuts a phone's download several times over. Inputs are small, so they skip it.
      perMessageDeflate: {
        threshold: 512,
        zlibDeflateOptions: { level: 3 },
        clientNoContextTakeover: true,
        concurrencyLimit: 8,
      },
    });
    this.wss.on('connection', (ws) => this.onConnection(ws));
    this.pinger = setInterval(() => this.pingAll(), PING_EVERY_MS);
  }

  listen(): Promise<number> {
    return new Promise((done) => {
      this.http.listen(this.opts.port, () => {
        const a = this.http.address();
        done(typeof a === 'object' && a ? a.port : this.opts.port);
      });
    });
  }

  close() {
    clearInterval(this.pinger);
    for (const room of this.rooms.values()) for (const c of room.values()) c.ws.terminate();
    this.rooms.clear();
    this.wss.close();
    this.http.close();
  }

  private onConnection(ws: WebSocket) {
    let joined: { code: string; userId: string } | null = null;
    let pending = false;
    const helloTimer = setTimeout(() => {
      if (!joined) ws.close(4000, 'hello timeout');
    }, HELLO_TIMEOUT_MS);

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;
      let msg: { t?: unknown; code?: unknown; token?: unknown; p?: unknown };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (joined) {
        if (msg.t === 'i') this.opts.findMatch(joined.code)?.handleInput(joined.userId, msg.p);
        return;
      }
      if (msg.t !== 'hello' || pending) return;
      if (typeof msg.code !== 'string' || typeof msg.token !== 'string' || msg.token.length > 8192) {
        ws.close(4001, 'bad hello');
        return;
      }
      const code = msg.code.toUpperCase().slice(0, 8);
      const token = msg.token;
      pending = true;
      void (async () => {
        const userId = await this.opts.verify(token).catch(() => null);
        pending = false;
        if (ws.readyState !== ws.OPEN) return;
        if (!userId) {
          ws.send(JSON.stringify({ t: 'err', reason: 'auth' }));
          ws.close(4003, 'auth');
          return;
        }
        const match = this.opts.findMatch(code);
        const team = match?.teamOf(userId);
        if (!match || !team) {
          // the match may not have started yet: the phone retries
          ws.send(JSON.stringify({ t: 'err', reason: 'no_match' }));
          ws.close(4004, 'no match');
          return;
        }
        clearTimeout(helloTimer);
        let room = this.rooms.get(code);
        if (!room) this.rooms.set(code, (room = new Map()));
        // one socket per player: a reload replaces the old one
        const old = room.get(userId);
        if (old && old.ws !== ws) old.ws.close(4005, 'replaced');
        room.set(userId, { ws, team, alive: true });
        joined = { code, userId };
        ws.send(JSON.stringify({ t: 'ok', team }));
      })();
    });

    ws.on('pong', () => {
      if (!joined) return;
      const c = this.rooms.get(joined.code)?.get(joined.userId);
      if (c && c.ws === ws) c.alive = true;
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (!joined) return;
      const room = this.rooms.get(joined.code);
      const c = room?.get(joined.userId);
      if (room && c?.ws === ws) {
        room.delete(joined.userId);
        if (!room.size) this.rooms.delete(joined.code);
      }
    });
    ws.on('error', () => undefined);
  }

  private pingAll() {
    for (const room of this.rooms.values())
      for (const c of room.values()) {
        if (!c.alive) {
          c.ws.terminate(); // missed a whole ping round: the phone is gone
          continue;
        }
        c.alive = false;
        try {
          c.ws.ping();
        } catch {
          /* closed */
        }
      }
  }

  /**
   * Send one team's snapshot (already JSON) to that team's sockets in a room.
   * Returns the user ids it reached, so the caller can fall back to Supabase for anyone else.
   */
  sendTeam(code: string, team: Team, viewJson: string): Set<string> {
    const reached = new Set<string>();
    const room = this.rooms.get(code);
    if (!room) return reached;
    let frame: string | null = null;
    for (const [userId, c] of room) {
      if (c.team !== team || c.ws.readyState !== c.ws.OPEN) continue;
      reached.add(userId); // a skipped snapshot still counts: this phone is on the direct link
      if (c.ws.bufferedAmount > this.maxBuffered) {
        // Never queue snapshots behind a slow link: each one is the whole state, so the next one
        // replaces this one anyway. Queueing is what makes lag grow and grow.
        this.skipped++;
        continue;
      }
      frame ??= `{"t":"s","v":${viewJson}}`;
      c.ws.send(frame);
    }
    return reached;
  }

  /** Players of a room currently on the direct link. */
  connected(code: string): Set<string> {
    return new Set(this.rooms.get(code)?.keys() ?? []);
  }

  /** The match is over: say so and hang up. */
  closeRoom(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const c of room.values()) c.ws.close(1000, 'match over');
    this.rooms.delete(code);
  }
}
