import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TuneServerError,
  deleteTune,
  leadingZeroBits,
  shareTune,
  solve,
} from "./server.js";
import { distinctProfiles, pidProfile, rateProfile, setup } from "./tune.js";

// The real one brings in the whole app, which needs a browser.
vi.mock("@/tabs/receiver/protocols.js", () => ({ TBS_CRSF_ID: 9 }));

function fc() {
  const tuning = { rates_type: 6, cyclic_ring: 150 };
  for (const axis of ["roll", "pitch", "yaw", "collective"]) {
    tuning[`${axis}_rc_rate`] = axis === "collective" ? 1.08 : 0.66;
    tuning[`${axis}_srate`] = 0.1;
    tuning[`${axis}_rc_expo`] = 0.2;
    tuning[`${axis}_setpoint_boost_gain`] = 0;
  }
  const PID_PROFILE = {
    yawStopGainCW: 115,
    yawStopGainCCW: 95,
    yawFFCyclicGain: 0,
    yawFFCollectiveGain: 30,
    hasMasterGain: false,
  };
  for (const axis of ["Roll", "Pitch", "Yaw"]) {
    PID_PROFILE[`gyroCutoff${axis}`] = 50;
    PID_PROFILE[`dtermCutoff${axis}`] = 15;
    PID_PROFILE[`btermCutoff${axis}`] = 15;
  }
  return {
    CONFIG: {
      apiVersion: "12.9.0",
      flightControllerVersion: "4.6.0",
      buildVersion: "4.6.0-RC1",
      buildRevision: "7cd3d21",
      manufacturerId: "RDMS",
      boardName: "NEXUS_XR",
      targetName: "STM32F7X2",
    },
    PIDS: [
      [75, 90, 0, 115, 7, 30],
      [115, 90, 55, 115, 7, 30],
      [70, 200, 12, 15, 10, 0],
    ],
    PID_PROFILE,
    GOVERNOR: {
      gov_headspeed: 1230,
      gov_gain: 20,
      gov_p_gain: 20,
      gov_i_gain: 50,
      gov_d_gain: 0,
      gov_f_gain: 10,
    },
    RC_TUNING: tuning,
    SERIAL_CONFIG: { ports: [{ functions: ["RX_SERIAL"] }] },
    SERVO_CONFIG: [760, 760, 760, 960].map((mid) => ({ mid, rate: 333 })),
    MIXER_CONFIG: { tail_rotor_mode: 0 },
    MOTOR_CONFIG: {
      main_rotor_gear_ratio: [13, 125],
      tail_rotor_gear_ratio: [22, 112],
    },
    RX_CONFIG: { serialrx_provider: 9 },
    TELEMETRY_CONFIG: {
      crsf_telemetry_mode: 1,
      crsf_telemetry_rate: 500,
      crsf_telemetry_ratio: 4,
    },
  };
}

describe("the shared tune", () => {
  it("has the gains, the tail and the governor of a PID profile", () => {
    const profile = pidProfile(fc(), 1, true);
    expect(profile.index).toBe(2);
    expect(profile.pitch).toEqual({
      p: 115,
      i: 90,
      d: 55,
      f: 115,
      b: 7,
      o: 30,
      gyro_hz: 50,
      d_hz: 15,
      b_hz: 15,
    });
    expect(profile.yaw).not.toHaveProperty("o");
    expect(profile.tail.stop_cw).toBe(115);
    expect(profile.governor.headspeed).toBe(1230);
    expect(profile).not.toHaveProperty("master");
    expect(pidProfile(fc(), 0, false)).not.toHaveProperty("governor");
  });

  it("has the rates as the Rates tab shows them", () => {
    const profile = rateProfile(fc(), 0);
    expect(profile.roll.rc_rate).toBeCloseTo(330);
    expect(profile.roll.rate).toBeCloseTo(10);
    expect(profile.roll.expo).toBeCloseTo(20);
    expect(profile.collective.rc_rate).toBeCloseTo(13.5);
    expect(profile.cyclic_ring).toBe(150);
  });

  it("leaves out rate settings the firmware doesn't have", () => {
    const FC = fc();
    FC.CONFIG.apiVersion = "12.7.0";
    const profile = rateProfile(FC, 0);
    expect(profile).not.toHaveProperty("cyclic_ring");
    expect(profile.roll).not.toHaveProperty("boost");
  });

  it("has the configured parts of the setup only", () => {
    const FC = fc();
    expect(setup(FC)).toEqual({
      firmware: "4.6.0-RC1",
      commit: "7cd3d21",
      manufacturer: "RadioMaster",
      board: "NEXUS_XR",
      servos: {
        cyclic: { center_us: 760, rate_hz: 333 },
        tail: { center_us: 960, rate_hz: 333 },
      },
      gearing: { main: [13, 125], tail: [22, 112] },
      receiver: { packet_rate_hz: 500, telemetry_ratio: 4 },
    });

    FC.MIXER_CONFIG.tail_rotor_mode = 1;
    expect(setup(FC).servos).not.toHaveProperty("tail");
    FC.SERIAL_CONFIG.ports[0].functions = ["SBUS_OUT"];
    FC.MOTOR_CONFIG.main_rotor_gear_ratio = [1, 1];
    FC.MOTOR_CONFIG.tail_rotor_gear_ratio = [1, 1];
    FC.RX_CONFIG.serialrx_provider = 2;
    expect(Object.keys(setup(FC))).toEqual([
      "firmware",
      "commit",
      "manufacturer",
      "board",
    ]);
  });

  it("copes with a flight controller that says little about itself", () => {
    const FC = fc();
    Object.assign(FC.CONFIG, {
      buildVersion: undefined,
      buildRevision: "norevis",
      manufacturerId: "",
      boardName: "",
    });
    const result = setup(FC);
    expect(result).toMatchObject({ firmware: "4.6.0", board: "STM32F7X2" });
    expect(result).not.toHaveProperty("commit");
    expect(result).not.toHaveProperty("manufacturer");

    FC.CONFIG.manufacturerId = "ABCD";
    expect(setup(FC).manufacturer).toBe("ABCD");
  });

  it("finds the profiles that aren't copies", () => {
    const profiles = [
      { index: 1, p: 1 },
      { index: 2, p: 2 },
      { index: 3, p: 1 },
    ];
    expect(distinctProfiles(profiles)).toEqual([1, 2]);
  });
});

describe("the tune server client", () => {
  afterEach(() => vi.unstubAllGlobals());

  const json = (status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  it("counts leading zero bits", () => {
    expect(leadingZeroBits([0x80])).toBe(0);
    expect(leadingZeroBits([0x00, 0x10])).toBe(11);
    expect(leadingZeroBits([0, 0])).toBe(16);
  });

  it("solves a challenge the way the server checks it", async () => {
    const nonce = await solve("1.2.3", 10);
    const hash = createHash("sha256").update(`1.2.3:${nonce}`).digest();
    expect(hash.readUInt16BE(0) >> 6).toBe(0);
  });

  it("stops when aborted", async () => {
    const abort = new AbortController();
    const solving = solve("1.2.3", 255, abort.signal);
    abort.abort();
    await expect(solving).rejects.toThrow();
  });

  it("sends the tune with the solved challenge", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(200, { challenge: "c", difficulty: 4 }))
      .mockResolvedValueOnce(json(201, { id: "x", url: "u", delete_key: "k" }));
    vi.stubGlobal("fetch", fetch);
    expect(await shareTune({ model: "A" }, true)).toEqual({
      id: "x",
      url: "u",
      delete_key: "k",
    });
    const body = JSON.parse(fetch.mock.calls[1][1].body);
    expect(body).toMatchObject({ challenge: "c", tune: { model: "A" }, listed: true });
    expect(body.nonce).toMatch(/^\d+$/);
  });

  it("doesn't give up on a tune that is being sent", async () => {
    const controller = new AbortController();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(200, { challenge: "c", difficulty: 1 }))
      .mockImplementationOnce(async (url, { signal }) => {
        controller.abort();
        signal.throwIfAborted();
        return json(201, { id: "x", delete_key: "k" });
      });
    vi.stubGlobal("fetch", fetch);
    const answer = await shareTune({ model: "A" }, true, controller.signal);
    expect(answer.delete_key).toBe("k");
  });

  it("passes on what the server says, and tells when there is no answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(json(429, { detail: "Too many." })),
    );
    await expect(shareTune({})).rejects.toThrow("Too many.");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const error = await shareTune({}).catch((e) => e);
    expect(error).toBeInstanceOf(TuneServerError);
    expect(error.message).toBe("");
  });

  it("counts a tune that is gone as deleted", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(404, {})));
    await expect(deleteTune("x", "k")).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(403, {})));
    await expect(deleteTune("x", "k")).rejects.toThrow(TuneServerError);
  });
});
