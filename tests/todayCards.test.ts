import assert from "node:assert/strict";
import { test } from "node:test";
import { todayCards } from "../src/domain/dashboard/today";

test("How are you hides once mood and energy are saved for today", () => {
  assert.equal(todayCards({ isToday: true, note: null, list: null, next: null }).feel, true);
  assert.equal(todayCards({ isToday: true, note: { mood: 4, energy: null }, list: null, next: null }).feel, true);
  assert.equal(todayCards({ isToday: true, note: { mood: 4, energy: 3 }, list: null, next: null }).feel, false);
  assert.equal(todayCards({ isToday: false, note: null, list: null, next: null }).feel, false);
});

test("Shopping shows only while a list has something left to buy", () => {
  assert.equal(todayCards({ isToday: true, note: null, list: null, next: null }).shopping, false);
  assert.equal(todayCards({ isToday: true, note: null, list: { open: 0 }, next: null }).shopping, false);
  assert.equal(todayCards({ isToday: true, note: null, list: { open: 2 }, next: null }).shopping, true);
});

test("The portion shows only when today has a meal planned", () => {
  assert.equal(todayCards({ isToday: true, note: null, list: null, next: null }).next, false);
  assert.equal(todayCards({ isToday: true, note: null, list: null, next: { name: "Soup" } }).next, true);
  assert.equal(todayCards({ isToday: false, note: null, list: null, next: { name: "Soup" } }).next, false);
});
