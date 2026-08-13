// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertPrivateJournalDirectory,
  fsyncDirectory,
  readPrivateFile,
  sameStableMetadata,
} from "./private-file";

const MAX_BYTES = 1024;

function fail(message: string): never {
  throw new Error(`test boundary is invalid: ${message}`);
}

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "private-file-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("readPrivateFile", () => {
  it("returns null when the file is absent", () => {
    expect(readPrivateFile(path.join(root, "missing"), "record", MAX_BYTES, fail)).toBeNull();
  });

  it("reads an owner-only regular file", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "contents", { mode: 0o600 });
    expect(readPrivateFile(target, "record", MAX_BYTES, fail)).toBe("contents");
  });

  it("rejects a symbolic link with the caller's failure", () => {
    const real = path.join(root, "real");
    const link = path.join(root, "link");
    fs.writeFileSync(real, "contents", { mode: 0o600 });
    fs.symlinkSync(real, link);
    expect(() => readPrivateFile(link, "record", MAX_BYTES, fail)).toThrow(
      "test boundary is invalid: record file ownership boundary is invalid",
    );
  });

  it("rejects a group- or world-readable file", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "contents", { mode: 0o644 });
    expect(() => readPrivateFile(target, "record", MAX_BYTES, fail)).toThrow(
      "record file ownership boundary is invalid",
    );
  });

  it("rejects a file larger than the caller's bound", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "x".repeat(MAX_BYTES + 1), { mode: 0o600 });
    expect(() => readPrivateFile(target, "record", MAX_BYTES, fail)).toThrow(
      "record file ownership boundary is invalid",
    );
  });

  it("rejects an empty file", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "", { mode: 0o600 });
    expect(() => readPrivateFile(target, "record", MAX_BYTES, fail)).toThrow(
      "record file ownership boundary is invalid",
    );
  });
});

describe("assertPrivateJournalDirectory", () => {
  it("creates a missing owner-only directory", () => {
    const directory = path.join(root, "journal");
    assertPrivateJournalDirectory(directory, fail);
    const stat = fs.lstatSync(directory);
    expect(stat.isDirectory()).toBe(true);
    expect(stat.mode & 0o077).toBe(0);
  });

  it("rejects a group- or world-accessible directory", () => {
    const directory = path.join(root, "journal");
    fs.mkdirSync(directory, { mode: 0o755 });
    expect(() => assertPrivateJournalDirectory(directory, fail)).toThrow(
      "journal directory must be a private real directory",
    );
  });
});

describe("fsyncDirectory", () => {
  it("flushes an existing directory without error", () => {
    expect(() => fsyncDirectory(root)).not.toThrow();
  });
});

describe("sameStableMetadata", () => {
  it("is true for two snapshots of one unchanged file", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "contents", { mode: 0o600 });
    const left = fs.lstatSync(target, { bigint: true });
    const right = fs.lstatSync(target, { bigint: true });
    expect(sameStableMetadata(left, right)).toBe(true);
  });

  it("is false once the file's contents change", () => {
    const target = path.join(root, "record.json");
    fs.writeFileSync(target, "contents", { mode: 0o600 });
    const left = fs.lstatSync(target, { bigint: true });
    fs.writeFileSync(target, "changed contents longer");
    const right = fs.lstatSync(target, { bigint: true });
    expect(sameStableMetadata(left, right)).toBe(false);
  });
});
