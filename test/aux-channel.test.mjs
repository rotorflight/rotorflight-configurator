import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTO_CHANNEL, channelFromFc } from '../src/js/aux_channel.js';

test('a saved AUTO (255) is shown as AUTO again', () => {
    assert.equal(channelFromFc(255), AUTO_CHANNEL);
});

test('real channels are left alone', () => {
    for (const channel of [0, 1, 13]) {
        assert.equal(channelFromFc(channel), channel);
    }
});
