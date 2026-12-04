import { RemotePlayer, SeasonType, WeatherCondition, WorldBuilding, WorldData, WorldProp } from '../types/game';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  color: string;
  text: string;
  timestamp: number;
}

export type ServerRoomMessage =
  | { type: 'room:joined'; code: string; clientId: string; world: WorldData; players: RemotePlayer[] }
  | { type: 'room:error'; error: string }
  | { type: 'player:joined'; player: RemotePlayer }
  | { type: 'player:left'; id: string }
  | { type: 'hero:moved'; id: string; x: number; y: number; facing: RemotePlayer['facing']; swingTimer: number }
  | { type: 'tile:painted'; tx: number; ty: number; tileType: number; elevation: number }
  | { type: 'structure:placed'; building: WorldBuilding }
  | { type: 'prop:placed'; prop: WorldProp }
  | { type: 'prop:removed'; propId: string }
  | { type: 'weather:updated'; weather: WeatherCondition }
  | { type: 'season:updated'; season: SeasonType }
  | { type: 'time:updated'; timeOfDay: number }
  | { type: 'chat:message'; id: string; senderId: string; senderName: string; color: string; text: string; timestamp: number };

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<(msg: ServerRoomMessage) => void>();
  public roomCode: string | null = null;
  public clientId: string = `cmd_${Math.random().toString(36).slice(2, 9)}`;
  public connected = false;

  public subscribe(fn: (msg: ServerRoomMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(msg: ServerRoomMessage): void {
    this.listeners.forEach((fn) => fn(msg));
  }

  private ensureSocket(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(this.ws);
    }

    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(url);

      socket.onopen = () => {
        this.ws = socket;
        this.connected = true;
        resolve(socket);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerRoomMessage;
          if (msg.type === 'room:joined') {
            this.roomCode = msg.code;
            this.clientId = msg.clientId;
          }
          this.emit(msg);
        } catch {
          // Ignore malformed message
        }
      };

      socket.onerror = () => {
        reject(new Error('WebSocket connection error.'));
      };

      socket.onclose = () => {
        this.connected = false;
        this.ws = null;
        this.roomCode = null;
      };
    });
  }

  public async createRoom(world: WorldData, playerName: string, color = '#F59E0B'): Promise<void> {
    const socket = await this.ensureSocket();
    socket.send(
      JSON.stringify({
        type: 'room:create',
        clientId: this.clientId,
        playerName,
        color,
        world,
      })
    );
  }

  public async joinRoom(code: string, playerName: string, color = '#38BDF8'): Promise<void> {
    const socket = await this.ensureSocket();
    socket.send(
      JSON.stringify({
        type: 'room:join',
        code: code.trim().toUpperCase(),
        clientId: this.clientId,
        playerName,
        color,
      })
    );
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.roomCode = null;
  }
}

export const multiplayerClient = new MultiplayerClient();
