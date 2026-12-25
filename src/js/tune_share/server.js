import { sha256 } from "@noble/hashes/sha2.js";

/*
    Client for tunes.rotorflight.org (rotorflight-tunes). Sharing needs no
    account. Instead the server asks for some work per tune, about a second
    for a pilot but costly for a spammer: find a nonce for which
    SHA-256("<challenge>:<nonce>") starts with `difficulty` zero bits.
*/

// VITE_TUNE_SERVER: e.g. http://localhost:8767 to try a local server.
export const TUNE_SERVER =
  import.meta.env?.VITE_TUNE_SERVER || "https://tunes.rotorflight.org";

const TIMEOUT = 20000;

/** `message` is the server's, fit to show; empty if it couldn't be reached. */
export class TuneServerError extends Error {
  constructor(message = "", status = 0) {
    super(message);
    this.status = status;
  }
}

async function request(path, { signal, ...init } = {}) {
  const timeout = AbortSignal.timeout(TIMEOUT);
  let response;
  try {
    response = await fetch(`${TUNE_SERVER}/api/v1/${path}`, {
      ...init,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok) {
      return response.status === 204 ? null : await response.json();
    }
  } catch (error) {
    signal?.throwIfAborted();
    console.error("Tune server:", error);
    throw new TuneServerError();
  }
  const problem = await response.json().catch(() => null);
  throw new TuneServerError(problem?.detail ?? "", response.status);
}

export function leadingZeroBits(hash) {
  let bits = 0;
  for (const byte of hash) {
    bits += Math.clz32(byte) - 24;
    if (byte !== 0) break;
  }
  return bits;
}

/** Solves a challenge in slices, so the app stays usable meanwhile. */
export async function solve(challenge, difficulty, signal) {
  const SLICE = 40; // ms
  const encoder = new TextEncoder();
  const prefix = sha256.create().update(encoder.encode(`${challenge}:`));
  let nonce = 0;
  for (;;) {
    signal?.throwIfAborted();
    const end = performance.now() + SLICE;
    while (performance.now() < end) {
      for (let i = 0; i < 200; i++, nonce++) {
        const hash = prefix.clone().update(encoder.encode(String(nonce)));
        if (leadingZeroBits(hash.digest()) >= difficulty) return String(nonce);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * Shares a tune; `listed` lets the site's search find it. Resolves to
 * { id, url, delete_key }, or { id, url, existing, listed } if exactly this
 * tune has been shared before, which stays listed or not as it was.
 *
 * `signal` only stops it before the tune is sent: afterwards the server may
 * have it already, and only its answer has the key to delete it.
 */
export async function shareTune(tune, listed, signal) {
  const { challenge, difficulty } = await request("challenge", { signal });
  const nonce = await solve(challenge, difficulty, signal);
  signal?.throwIfAborted();
  return request("tunes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challenge, nonce, tune, listed }),
  });
}

/** Deletes a shared tune. One that is already gone counts as deleted. */
export async function deleteTune(id, deleteKey) {
  try {
    await request(`tunes/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${deleteKey}` },
    });
  } catch (error) {
    if (error.status !== 404) throw error;
  }
}
