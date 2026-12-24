import { log } from "@jaypie/logger";
import { restoreLog, spyLog } from "@jaypie/testkit";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Subject
import expressHandler from "../expressHandler.js";
import expressStreamHandler from "../expressStreamHandler.js";

//
//
// Mock modules
//

vi.mock("../getCurrentInvokeUuid.adapter.js");

//
//
// Constants
//

const HEADER = "x-amz-security-token";
const TOKEN = "MOCK_SESSION_TOKEN_IQoJb3JpZ2luX2VjEXAMPLE";

//
//
// Helpers
//

function loggedHeaders(): Record<string, string | string[] | undefined> {
  const call = (
    log.info.var as unknown as { mock: { calls: unknown[][] } }
  ).mock.calls.find((args) => Boolean((args[0] as { req?: unknown }).req));
  if (!call) throw new Error("Request was never logged");
  return (
    call[0] as {
      req: { headers: Record<string, string | string[] | undefined> };
    }
  ).req.headers;
}

beforeEach(() => {
  spyLog(log);
});

afterEach(() => {
  restoreLog(log);
  vi.clearAllMocks();
});

//
//
// Run tests
//

describe("Issue 651: x-amz-security-token is redacted by default", () => {
  describe("Security", () => {
    it("Redacts the session token in expressHandler", async () => {
      const app = express();
      app.use(expressHandler(() => ({ ok: true })));

      await request(app).get("/").set(HEADER, TOKEN);

      const headers = loggedHeaders();
      expect(headers[HEADER]).toBeDefined();
      expect(headers[HEADER]).not.toContain(TOKEN);
    });

    it("Redacts the session token in expressStreamHandler", async () => {
      const app = express();
      app.use(
        expressStreamHandler(async (_req, res) => {
          res.write("event: message\ndata: {}\n\n");
        }),
      );

      await request(app).get("/").set(HEADER, TOKEN);

      const headers = loggedHeaders();
      expect(headers[HEADER]).toBeDefined();
      expect(headers[HEADER]).not.toContain(TOKEN);
    });
  });

  describe("Features", () => {
    it("Leaves the header on the request for the controller", async () => {
      let received: unknown;
      const app = express();
      app.use(
        expressHandler((req) => {
          received = req.headers[HEADER];
          return { ok: true };
        }),
      );

      await request(app).get("/").set(HEADER, TOKEN);

      expect(received).toBe(TOKEN);
    });
  });
});
