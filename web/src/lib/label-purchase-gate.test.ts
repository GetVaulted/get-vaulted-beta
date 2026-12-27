import { beforeEach, describe, expect, it, vi } from "vitest";

const getBool = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin/admin-settings", () => ({ getBoolAdminSetting: getBool }));

import {
  LABEL_PURCHASES_PAUSED_CODE,
  LABEL_PURCHASES_PAUSED_MESSAGE,
  LabelPurchasesPausedError,
  areLabelPurchasesPaused,
  assertLabelPurchasesAllowed,
  isLabelPurchasesPausedError,
  labelPurchasesPausedResponse,
} from "./label-purchase-gate";

describe("label purchase pause", () => {
  beforeEach(() => {
    getBool.mockReset();
  });

  it("allows purchases when the switch is off", async () => {
    getBool.mockResolvedValue(false);
    await expect(assertLabelPurchasesAllowed()).resolves.toBeUndefined();
    expect(getBool).toHaveBeenCalledWith("shipping_labels_paused");
  });

  it("refuses purchases when the switch is on", async () => {
    getBool.mockResolvedValue(true);
    await expect(assertLabelPurchasesAllowed()).rejects.toBeInstanceOf(LabelPurchasesPausedError);
    await expect(assertLabelPurchasesAllowed()).rejects.toThrow(LABEL_PURCHASES_PAUSED_MESSAGE);
  });

  it("fails open if the setting cannot be read", async () => {
    getBool.mockImplementation(async () => {
      throw new Error("db down");
    });
    expect(await areLabelPurchasesPaused()).toBe(false);
    await expect(assertLabelPurchasesAllowed()).resolves.toBeUndefined();
  });

  it("turns the error into a 503 with the code, and ignores other errors", async () => {
    const res = labelPurchasesPausedResponse(new LabelPurchasesPausedError());
    expect(res?.status).toBe(503);
    expect(await res?.json()).toEqual({ error: LABEL_PURCHASES_PAUSED_MESSAGE, code: LABEL_PURCHASES_PAUSED_CODE });
    expect(labelPurchasesPausedResponse(new Error("boom"))).toBeNull();
    expect(isLabelPurchasesPausedError("nope")).toBe(false);
  });
});
