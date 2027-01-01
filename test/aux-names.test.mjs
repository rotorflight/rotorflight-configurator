import assert from 'node:assert/strict';
import test from 'node:test';
import {
    AUX_NAME_LENGTH,
    cleanAuxName,
    decodeAuxNames,
    encodeAuxName,
    encodeAuxNames,
    withAuxName,
} from '../src/js/aux_names.js';

test('a name is cut to what the firmware accepts', () => {
    assert.equal(cleanAuxName('  Rescue '), 'Rescue');
    assert.equal(cleanAuxName('Rate profile select'), 'Rate profile');
    assert.equal(cleanAuxName('Bank #2'), 'Bank 2');
    assert.equal(cleanAuxName('Rescue?'), 'Rescue');
    assert.equal(cleanAuxName('H\u00f6he\t'), 'Hhe');
    assert.equal(cleanAuxName('-'), '');
    assert.equal(cleanAuxName(undefined), '');
    // The cut can end on a space
    assert.equal(cleanAuxName('Rate profil e'), 'Rate profil');
});

test('labels carry the name only when there is one', () => {
    const names = ['Arm', ''];
    assert.equal(withAuxName('AUX 1', names, 0), 'AUX 1 (Arm)');
    assert.equal(withAuxName('AUX 2', names, 1), 'AUX 2');
    assert.equal(withAuxName('AUX 9', names, 8), 'AUX 9');
    assert.equal(withAuxName('Roll', names, -5), 'Roll');
    assert.equal(withAuxName('AUX 1', null, 0), 'AUX 1');
});

test('names survive the MSP reply', () => {
    const names = ['Arm', '', 'Rate profile'];
    const bytes = encodeAuxNames(names);
    assert.equal(bytes.length, 2 + 3 * AUX_NAME_LENGTH);
    assert.deepEqual(decodeAuxNames(bytes), names);
});

test('firmware without names sends an empty reply', () => {
    assert.equal(decodeAuxNames(new Uint8Array(0)), null);
});

test('a longer name field from later firmware is read in step', () => {
    const bytes = Uint8Array.from([2, 3, 65, 66, 67, 68, 0, 0]);
    assert.deepEqual(decodeAuxNames(bytes), ['ABC', 'D']);
});

test('a set request is the channel and the cleaned name', () => {
    assert.deepEqual(encodeAuxName(4, ' Arm '), [4, 65, 114, 109]);
    assert.deepEqual(encodeAuxName(4, ''), [4]);
});
