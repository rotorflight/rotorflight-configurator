import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    AUX_CHANNEL_OPTIONS,
    LED_AUX_CHANNEL,
    LED_SPECIAL,
    MODE_OPTIONS,
} from '../src/tabs/led_strip/constants.js';

const messages = JSON.parse(readFileSync(new URL('../locales/en/messages.json', import.meta.url)));

test('LED modes are numbered like the firmware (ledModeIndex_e)', () => {
    assert.deepEqual(
        MODE_OPTIONS.map((key) => messages[key].message),
        ['Orientation', 'Horizon', 'Angle', 'Rescue'],
    );
    assert.equal(LED_SPECIAL, MODE_OPTIONS.length);
    assert.equal(LED_AUX_CHANNEL, LED_SPECIAL + 1);
});

test('the color modifier channels are in rcCommand[] order', () => {
    assert.deepEqual(
        AUX_CHANNEL_OPTIONS.slice(0, 6).map((key) => messages[key].message),
        ['Roll', 'Pitch', 'Yaw', 'Collective', 'Throttle', 'AUX 1'],
    );
    // The FC only accepts values below LED_CONFIGURABLE_COLOR_COUNT
    assert.ok(AUX_CHANNEL_OPTIONS.length <= 16);
});
