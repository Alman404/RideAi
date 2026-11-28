import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { loadUserById, verifyAuthToken, type UserRole } from './auth.ts';

interface SocketClient {
  ws: WebSocket;
  userId: string;
  role: UserRole;
}

const clients = new Set<SocketClient>();

export function setupWebSocketServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token');
    if (!token) {
      ws.close(4001, 'Missing token');
      return;
    }

    const payload = verifyAuthToken(token);
    if (!payload) {
      ws.close(4002, 'Invalid token');
      return;
    }

    const user = loadUserById(payload.sub);
    if (!user || user.is_suspended) {
      ws.close(4003, 'Unauthorized');
      return;
    }

    const client: SocketClient = { ws, userId: user.id, role: user.role };
    clients.add(client);

    ws.send(JSON.stringify({ type: 'ws:connected', userId: user.id, role: user.role }));

    ws.on('close', () => {
      clients.delete(client);
    });

    ws.on('error', () => {
      clients.delete(client);
    });
  });
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  const message = JSON.stringify({ type: event, payload, timestamp: Date.now() });
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

export function emitToUsers(userIds: string[], event: string, payload: unknown): void {
  const idSet = new Set(userIds);
  const message = JSON.stringify({ type: event, payload, timestamp: Date.now() });
  for (const client of clients) {
    if (idSet.has(client.userId) && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

export function emitToRole(role: UserRole, event: string, payload: unknown): void {
  const message = JSON.stringify({ type: event, payload, timestamp: Date.now() });
  for (const client of clients) {
    if (client.role === role && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}
