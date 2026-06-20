import type { Types } from "mongoose";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        role: "user" | "super_admin";
        objectId: Types.ObjectId;
        sessionId?: string;
      };
    }
  }
}

export {};
