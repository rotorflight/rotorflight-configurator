// Data bytes in a record of each type; undefined = any number.
const RECORD_LENGTHS = {
    0x00: undefined,    // data
    0x01: 0,            // end of file
    0x02: 2,            // extended segment address
    0x03: 4,            // start segment address
    0x04: 2,            // extended linear address
    0x05: 4,            // start linear address
};

// A record is ":" and hex digit pairs: byte count, address (2), type, data and
// a checksum that makes all of them add up to 0.
function is_valid_record(record) {
    if (!/^:(?:[0-9a-f]{2}){5,}$/i.test(record)) return false;
    const byte_count = parseInt(record.substr(1, 2), 16);
    if (record.length !== 11 + byte_count * 2) return false;
    const type = parseInt(record.substr(7, 2), 16);
    if (!(type in RECORD_LENGTHS) || (RECORD_LENGTHS[type] ?? byte_count) !== byte_count) return false;

    let sum = 0;
    for (let needle = 1; needle < record.length; needle += 2) {
        sum += parseInt(record.substr(needle, 2), 16);
    }
    return (sum & 0xFF) === 0;
}

// input = string
// result = if hex file is valid, result is an object
//          if hex file wasn't valid (a line is no intact record, or there is no data), result will be null
function read_hex_file(data) {
    data = data.split("\n");

    let hexfile_valid = true; // if any of the lines isn't an intact record, this variable flips to false

    const result = {
        data:                   [],
        end_of_file:            false,
        bytes_total:            0,
        start_linear_address:   0,
    };

    let extended_linear_address = 0;
    let next_address = 0;

    // Data after this goes to a different place, even if the lower 16 bits of
    // its address happen to continue the previous record's.
    function set_base_address(address) {
        if (address !== extended_linear_address) next_address = 0;
        extended_linear_address = address;
    }

    for (let i = 0; i < data.length && hexfile_valid; i++) {
        data[i] = data[i].trim();
        if (data[i] === "") continue;
        if (!is_valid_record(data[i])) {
            hexfile_valid = false;
            break;
        }

        // each byte is represnted by two chars
        const byte_count = parseInt(data[i].substr(1, 2), 16);
        const address = parseInt(data[i].substr(3, 4), 16);
        const record_type = parseInt(data[i].substr(7, 2), 16);
        const content = data[i].substr(9, byte_count * 2); // still in string format

        switch (record_type) {
            case 0x00: { // data record
                if (byte_count === 0) break;
                if (address !== next_address || next_address === 0) {
                    result.data.push({'address': extended_linear_address + address, 'bytes': 0, 'data': []});
                }

                // store address for next comparison
                next_address = address + byte_count;

                // process data
                for (let needle = 0; needle < byte_count * 2; needle += 2) { // * 2 because of 2 hex chars per 1 byte
                    const num = parseInt(content.substr(needle, 2), 16); // get one byte in hex and convert it to decimal
                    const data_block = result.data.length - 1;

                    result.data[data_block].data.push(num);
                    result.data[data_block].bytes++;

                    result.bytes_total++;
                }
                break;
            }
            case 0x01: // end of file record
                result.end_of_file = true;
                break;
            case 0x02: // extended segment address record
                set_base_address(parseInt(content, 16) * 16);
                break;
            case 0x03: // start segment address record
                // not implemented
                if (parseInt(content, 16) != 0) { // ignore if segment is 0
                    console.log('start segment address record found - NOT IMPLEMENTED !!!');
                }
                break;
            case 0x04: // extended linear address record
                // input address is UNSIGNED
                set_base_address(((parseInt(content.substr(0, 2), 16) << 24) | parseInt(content.substr(2, 2), 16) << 16) >>> 0);
                break;
            case 0x05: // start linear address record
                result.start_linear_address = parseInt(content, 16);
                break;
        }
    }

    if (result.end_of_file && hexfile_valid && result.bytes_total > 0) {
        postMessage(result);
    } else {
        postMessage(null);
    }
}

const TIME_LABEL = 'HEX_PARSER - File parsed in';

onmessage = function(event) {
    console.time(TIME_LABEL);

    read_hex_file(event.data);

    // terminate worker
    console.timeEnd(TIME_LABEL);
    close();
};
