import assert from "node:assert/strict";
import test from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { fmtPace } from "../src/domain/me/workouts";
import { ChatApiError, startConversation, toChatError } from "../src/domain/chat/engine";
import { recordConsent } from "../src/domain/chat/consent";
import { listConversations } from "../src/domain/chat/store";
import { migratedDb } from "./helpers";

test("a failed first question carries its conversation, so a new chat can Try again", async () => {
  const { db } = await migratedDb();
  await recordConsent(db, "claude.aggregates", true, "dev");
  const billing = new Anthropic.BadRequestError(
    400,
    { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } },
    "x",
    new Headers(),
  );
  const err = await startConversation({ db, deviceId: "dev", create: async () => Promise.reject(billing) }, "How did I sleep?").catch((e) => e);
  assert.ok(err instanceof ChatApiError);
  assert.equal(err.kind, "billing");
  assert.ok(err.conversationId, "the screen gets the id to retry with");
  const [conv] = await listConversations(db);
  assert.equal(err.conversationId, conv.id);
});

test("pace per km", () => {
  assert.equal(fmtPace(39 * 60, 5600), "6:58 /km");
  assert.equal(fmtPace(600, null), null);
});

test("an out-of-credits 400 becomes a billing error with a plain message and the API detail kept apart", () => {
  const body = {
    type: "error",
    error: {
      type: "invalid_request_error",
      message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
    },
  };
  const e = toChatError(new Anthropic.BadRequestError(400, body, "x", new Headers({ "request-id": "req_123" })));
  assert.equal(e.kind, "billing");
  assert.doesNotMatch(e.message, /\{|invalid_request_error/);
  assert.match(e.detail ?? "", /credit balance is too low/);
});
