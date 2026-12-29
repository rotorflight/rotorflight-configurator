import { describe, expect, it } from "vitest";

import {
  OP_SET,
  isConfiguredOutput,
  outputLabel,
  passthroughChannel,
  passthroughOutputs,
  passthroughRule,
  rcChannelInput,
  setPassthrough,
} from "./rules.js";

const t = (key, args) => (args ? `${key}:${Object.values(args).join(",")}` : key);

function nullRule() {
  return { oper: 0, src: 0, dst: 0, offset: 0, weight: 0 };
}

// 4 PWM servos, 18 bus servos, one motor (API 12.11)
const layout = {
  unified: true,
  pwmServos: 4,
  busServos: 18,
  motors: 1,
  busSources: undefined,
  busLabel: "SBUS",
};

describe("RC channel passthrough", () => {
  it("takes the RC channel inputs", () => {
    expect(rcChannelInput(1)).toBe(11); // MIXER_IN_RC_CHANNEL_ROLL
    expect(rcChannelInput(6)).toBe(16); // MIXER_IN_RC_CHANNEL_AUX1
    expect(rcChannelInput(18)).toBe(28); // MIXER_IN_RC_CHANNEL_18
  });

  it("is a full-weight Set rule", () => {
    expect(passthroughRule(7, 12)).toEqual({
      oper: OP_SET,
      src: 17,
      dst: 12,
      offset: 0,
      weight: 1000,
    });
  });

  it("offers servo outputs that exist and nothing drives yet", () => {
    const rules = [{ oper: OP_SET, src: 17, dst: 6, offset: 0, weight: 1000 }];
    while (rules.length < 48) rules.push(nullRule());
    // the swash and the tail servo are built in
    const builtin = new Set([1, 2, 3, 4]);

    const outputs = passthroughOutputs(rules, builtin, layout);
    expect(outputs[0]).toBe(5);
    expect(outputs).not.toContain(6);
    expect(outputs).toContain(18);
    // no servo 19 with 18 bus servos, no motors
    expect(outputs).not.toContain(19);
    expect(outputs.every((index) => index < 27)).toBe(true);
  });
});

describe("outputs with the one servo list", () => {
  it("names a bus-only output by the bus", () => {
    expect(isConfiguredOutput(18, layout)).toBe(true);
    expect(isConfiguredOutput(19, layout)).toBe(false);
    expect(outputLabel(10, layout, t)).toBe("mixerOutputBusNamed:SBUS,10");
    expect(outputLabel(2, layout, t)).toBe(
      "mixerOutputServoAndBus:mixerOutputServo2,mixerOutputBusNamed:SBUS,2",
    );
  });
});

describe("passthrough on the Servos tab", () => {
  function padded(rules) {
    const out = rules.map((rule) => ({ ...rule }));
    while (out.length < 8) out.push(nullRule());
    return out;
  }

  it("reads the channel an output passes through", () => {
    const rules = padded([
      { oper: OP_SET, src: 16, dst: 6, offset: 0, weight: 1000 },
      { oper: OP_SET, src: 1, dst: 7, offset: 0, weight: 500 },
      { oper: OP_SET, src: 17, dst: 8, offset: 100, weight: 1000 },
    ]);
    expect(passthroughChannel(rules, 6)).toBe(6);
    expect(passthroughChannel(rules, 5)).toBe(0);
    // another rule, or an RC channel with an offset: not a passthrough
    expect(passthroughChannel(rules, 7)).toBe(-1);
    expect(passthroughChannel(rules, 8)).toBe(-1);
  });

  it("adds, changes and removes a passthrough", () => {
    const rules = padded([
      { oper: OP_SET, src: 1, dst: 5, offset: 0, weight: 500 },
      { oper: OP_SET, src: 1, dst: 9, offset: 0, weight: 500 },
    ]);

    expect(setPassthrough(rules, 6, 7, nullRule)).toBe(true);
    // grouped after the existing rules, compacted
    expect(rules[2]).toEqual(passthroughRule(7, 6));
    expect(passthroughChannel(rules, 6)).toBe(7);

    expect(setPassthrough(rules, 6, 9, nullRule)).toBe(true);
    expect(passthroughChannel(rules, 6)).toBe(9);

    expect(setPassthrough(rules, 6, 0, nullRule)).toBe(true);
    expect(passthroughChannel(rules, 6)).toBe(0);
    expect(rules.slice(0, 2).map((rule) => rule.dst)).toEqual([5, 9]);
    expect(rules).toHaveLength(8);
  });

  it("leaves an output with other rules alone", () => {
    const rules = padded([
      { oper: OP_SET, src: 1, dst: 5, offset: 0, weight: 500 },
    ]);
    expect(setPassthrough(rules, 5, 6, nullRule)).toBe(false);
    expect(rules[0].src).toBe(1);
  });

  it("sees rules past an unused slot", () => {
    const rules = padded([
      { oper: OP_SET, src: 1, dst: 5, offset: 0, weight: 500 },
      nullRule(),
      { oper: OP_SET, src: 1, dst: 6, offset: 0, weight: 500 },
      { oper: OP_SET, src: 16, dst: 7, offset: 0, weight: 1000 },
    ]);
    expect(passthroughChannel(rules, 6)).toBe(-1);
    expect(passthroughChannel(rules, 7)).toBe(6);
    expect(passthroughOutputs(rules, new Set(), layout)).not.toContain(6);
    expect(setPassthrough(rules, 6, 7, nullRule)).toBe(false);
    expect(setPassthrough(rules, 7, 8, nullRule)).toBe(true);
    expect(rules[3].src).toBe(rcChannelInput(8));
    expect(setPassthrough(rules, 7, 0, nullRule)).toBe(true);
    expect(passthroughChannel(rules, 7)).toBe(0);
    expect(rules).toHaveLength(8);
  });

  it("needs a free rule", () => {
    const rules = Array.from({ length: 2 }, (_, i) => ({
      oper: OP_SET,
      src: 1,
      dst: 10 + i,
      offset: 0,
      weight: 500,
    }));
    expect(setPassthrough(rules, 6, 7, nullRule)).toBe(false);
  });
});
