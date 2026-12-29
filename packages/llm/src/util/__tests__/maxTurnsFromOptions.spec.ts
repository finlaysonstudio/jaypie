import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_TURNS_ABSOLUTE_LIMIT,
  MAX_TURNS_DEFAULT_LIMIT,
  maxTurnsFromOptions,
} from "../maxTurnsFromOptions";
import type { LlmOperateOptions } from "../../types/LlmProvider.interface";

const warn = vi.hoisted(() => vi.fn());

vi.mock("../logger.js", () => ({
  getLogger: () => ({ warn }),
}));

describe("maxTurnsFromOptions", () => {
  beforeEach(() => {
    warn.mockClear();
  });

  describe("Base Cases", () => {
    it("is a Function", () => {
      expect(maxTurnsFromOptions).toBeFunction();
    });

    it("returns a number", () => {
      const result = maxTurnsFromOptions({});
      expect(result).toBeNumber();
    });
  });

  describe("Features", () => {
    it("returns default limit (24) when turns is undefined", () => {
      const options: LlmOperateOptions = {};
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(MAX_TURNS_DEFAULT_LIMIT);
    });

    it("returns default limit (24) when turns is true", () => {
      const options: LlmOperateOptions = { turns: true };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(MAX_TURNS_DEFAULT_LIMIT);
    });

    it("returns 1 when turns is false", () => {
      const options: LlmOperateOptions = { turns: false };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(1);
    });

    it("returns 1 when turns is 0", () => {
      const options: LlmOperateOptions = { turns: 0 };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(1);
    });

    it("returns the specified number when turns is a positive number", () => {
      const options: LlmOperateOptions = { turns: 5 };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(5);
    });

    it("caps returns at MAX_TURNS_ABSOLUTE_LIMIT (72) when turns is a large positive number", () => {
      const options: LlmOperateOptions = { turns: 100 };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(MAX_TURNS_ABSOLUTE_LIMIT);
    });

    it("returns default limit (24) when turns is a negative number", () => {
      const options: LlmOperateOptions = { turns: -5 };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(MAX_TURNS_DEFAULT_LIMIT);
    });

    it("returns 1 for other falsy values like null", () => {
      // @ts-expect-error Testing with null even though it's not in the type
      const options: LlmOperateOptions = { turns: null };
      const result = maxTurnsFromOptions(options);
      expect(result).toBe(1);
    });
  });

  describe("maxTurnsLimit (Issue #665)", () => {
    it("raises the cap", () => {
      expect(maxTurnsFromOptions({ maxTurnsLimit: 100, turns: 100 })).toBe(100);
      expect(warn).not.toHaveBeenCalled();
    });

    it("caps turns at the raised limit", () => {
      expect(maxTurnsFromOptions({ maxTurnsLimit: 100, turns: 150 })).toBe(100);
      expect(warn).toHaveBeenCalledOnce();
    });

    it("leaves the default alone when turns is not a number", () => {
      expect(maxTurnsFromOptions({ maxTurnsLimit: 100 })).toBe(
        MAX_TURNS_DEFAULT_LIMIT,
      );
      expect(maxTurnsFromOptions({ maxTurnsLimit: 100, turns: true })).toBe(
        MAX_TURNS_DEFAULT_LIMIT,
      );
      expect(maxTurnsFromOptions({ maxTurnsLimit: 100, turns: false })).toBe(1);
    });

    it("holds the default to a lower limit", () => {
      expect(maxTurnsFromOptions({ maxTurnsLimit: 10 })).toBe(10);
      expect(maxTurnsFromOptions({ maxTurnsLimit: 10, turns: -1 })).toBe(10);
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([0, -1, NaN])("ignores an invalid limit of %s", (maxTurnsLimit) => {
      expect(maxTurnsFromOptions({ maxTurnsLimit, turns: 100 })).toBe(
        MAX_TURNS_ABSOLUTE_LIMIT,
      );
    });
  });

  describe("Observability", () => {
    it("warns when turns is reduced to the cap", () => {
      maxTurnsFromOptions({ turns: 100 });
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain("100");
      expect(warn.mock.calls[0][0]).toContain(`${MAX_TURNS_ABSOLUTE_LIMIT}`);
      expect(warn.mock.calls[0][0]).toContain("maxTurnsLimit");
    });

    it("does not warn at or below the cap", () => {
      maxTurnsFromOptions({});
      maxTurnsFromOptions({ turns: MAX_TURNS_ABSOLUTE_LIMIT });
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
