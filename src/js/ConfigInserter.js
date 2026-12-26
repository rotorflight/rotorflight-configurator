export const ConfigInserter = function () {
};

const CUSTOM_DEFAULTS_POINTER_ADDRESS = 0x08002800;
const BLOCK_SIZE = 16384;
// The firmware ignores a config that doesn't start with this.
const CONFIG_MARKER = '## Rotorflight Custom Defaults';

function seek(firmware, address) {
    let index = 0;
    for (; index < firmware.data.length && address >= firmware.data[index].address + firmware.data[index].bytes; index++);

    const result = {
        lineIndex: index
    };

    if (firmware.data[index] && address >= firmware.data[index].address) {
        result.byteIndex = address - firmware.data[index].address;
    }

    return result;
}

function readUint32(firmware, index) {
    let result = 0;
    for (let position = 0; position < 4; position++) {
        result += firmware.data[index.lineIndex].data[index.byteIndex++] << (8 * position);
        if (index.byteIndex >= firmware.data[index.lineIndex].bytes) {
            index.lineIndex++;
            index.byteIndex = 0;
        }
    }

    return result;
}

function getCustomDefaultsArea(firmware) {
    const result = {};

    const index = seek(firmware, CUSTOM_DEFAULTS_POINTER_ADDRESS);

    if (index.byteIndex === undefined) {
        return;
    }

    result.startAddress = readUint32(firmware, index);
    result.endAddress = readUint32(firmware, index);

    return result;
}

function readByte(firmware, address) {
    const block = firmware.data.find((block) => address >= block.address && address < block.address + block.bytes);

    return block?.data[address - block.address];
}

// The board config a firmware file already contains, or null. Any address can
// be missing here: the file doesn't have to be a Rotorflight image.
export function readBoardConfig(firmware) {
    const pointer = [0, 1, 2, 3].map((offset) => readByte(firmware, CUSTOM_DEFAULTS_POINTER_ADDRESS + offset));
    if (pointer.includes(undefined)) return null;

    let address = (pointer[0] | pointer[1] << 8 | pointer[2] << 16 | pointer[3] << 24) >>> 0;
    let config = '';
    // 0 terminates the config, 0xFF is empty flash
    for (let byte = readByte(firmware, address); byte && byte !== 0xFF; byte = readByte(firmware, ++address)) {
        config += String.fromCharCode(byte);
        // Not what the firmware takes for a config, so no use reading on.
        if (!CONFIG_MARKER.startsWith(config) && !config.startsWith(CONFIG_MARKER)) return null;
    }

    return config.startsWith(CONFIG_MARKER) ? config : null;
}

function generateData(firmware, input, startAddress) {
    let address = startAddress;

    const index = seek(firmware, address);

    if (index.byteIndex !== undefined) {
        throw new Error('Configuration area in firmware not free.');
    }

    // Add 0 terminator
    input = input + '\0';

    let inputIndex = 0;
    while (inputIndex < input.length) {
        const remaining = input.length - inputIndex;
        const line = {
            address: address,
            bytes: BLOCK_SIZE > remaining ? remaining : BLOCK_SIZE,
            data: []
        };

        if (firmware.data[index.lineIndex] && (line.address + line.bytes) > firmware.data[index.lineIndex].address) {
            throw new Error("Aborting data generation, free area too small.");
        }

        for (let i = 0; i < line.bytes; i++) {
            line.data.push(input.charCodeAt(inputIndex++));
        }

        address = address + line.bytes;

        firmware.data.splice(index.lineIndex++, 0, line);
    }

    firmware.bytes_total += input.length;
}

const CONFIG_LABEL = `Custom defaults inserted in`;

ConfigInserter.prototype.insertConfig = function (firmware, input) {
    console.time(CONFIG_LABEL);

    const customDefaultsArea = getCustomDefaultsArea(firmware);

    if (!customDefaultsArea || customDefaultsArea.endAddress - customDefaultsArea.startAddress === 0) {
        return false;
    } else if (input.length >= customDefaultsArea.endAddress - customDefaultsArea.startAddress) {
        throw new Error(`Custom defaults area too small (${customDefaultsArea.endAddress - customDefaultsArea.startAddress} bytes), ${input.length + 1} bytes needed.`);
    }

    generateData(firmware, input, customDefaultsArea.startAddress);

    console.timeEnd(CONFIG_LABEL);

    return true;
};
