import { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { getConfig } from "../config/env.js";
import { logger } from "../config/logger.js";

let io: SocketIOServer | null = null;

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  const cfg = getConfig();
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: cfg.corsAllowedOrigins,
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    logger.debug({ socketId: socket.id }, "Socket.IO client connected");
    socket.on("disconnect", () => {
      logger.debug({ socketId: socket.id }, "Socket.IO client disconnected");
    });
  });

  return io;
}

export function getRealtime(): SocketIOServer | null {
  return io;
}
