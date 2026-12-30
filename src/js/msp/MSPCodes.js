//MSPCodes needs to be re-integrated inside MSP object
export const MSPCodes = {
    MSP_API_VERSION:                1,
    MSP_FC_VARIANT:                 2,
    MSP_FC_VERSION:                 3,
    MSP_BOARD_INFO:                 4,
    MSP_BUILD_INFO:                 5,

    MSP_NAME:                       10,
    MSP_SET_NAME:                   11,
    MSP_PILOT_CONFIG:               12,
    MSP_SET_PILOT_CONFIG:           13,
    MSP_FLIGHT_STATS:               14,
    MSP_SET_FLIGHT_STATS:           15,

    MSP_BATTERY_CONFIG:             32,
    MSP_SET_BATTERY_CONFIG:         33,
    MSP_MODE_RANGES:                34,
    MSP_SET_MODE_RANGE:             35,
    MSP_FEATURE_CONFIG:             36,
    MSP_SET_FEATURE_CONFIG:         37,
    MSP_BOARD_ALIGNMENT_CONFIG:     38,
    MSP_SET_BOARD_ALIGNMENT_CONFIG: 39,
    MSP_CURRENT_METER_CONFIG:       40,
    MSP_SET_CURRENT_METER_CONFIG:   41,
    MSP_MIXER_CONFIG:               42,
    MSP_SET_MIXER_CONFIG:           43,
    MSP_RX_CONFIG:                  44,
    MSP_SET_RX_CONFIG:              45,
    MSP_LED_COLORS:                 46,
    MSP_SET_LED_COLORS:             47,
    MSP_LED_STRIP_CONFIG:           48,
    MSP_SET_LED_STRIP_CONFIG:       49,
    MSP_RSSI_CONFIG:                50,
    MSP_SET_RSSI_CONFIG:            51,
    MSP_ADJUSTMENT_RANGES:          52,
    MSP_SET_ADJUSTMENT_RANGE:       53,
    MSP_SERIAL_CONFIG:              54,
    MSP_SET_SERIAL_CONFIG:          55,
    MSP_VOLTAGE_METER_CONFIG:       56,
    MSP_SET_VOLTAGE_METER_CONFIG:   57,
    MSP_SONAR:                      58,
    MSP_DEBUG_CONFIG:               59,
    MSP_SET_DEBUG_CONFIG:           60,
    MSP_ARMING_CONFIG:              61,
    MSP_SET_ARMING_CONFIG:          62,
    MSP_RX_MAP:                     64,
    MSP_SET_RX_MAP:                 65,
    MSP_RC_CONFIG:                  66,
    MSP_SET_RC_CONFIG:              67,
    MSP_SET_REBOOT:                 68,
    MSP_BF_BUILD_INFO:              69, // Not used
    MSP_DATAFLASH_SUMMARY:          70,
    MSP_DATAFLASH_READ:             71,
    MSP_DATAFLASH_ERASE:            72,
    MSP_TELEMETRY_CONFIG:           73,
    MSP_SET_TELEMETRY_CONFIG:       74,
    MSP_FAILSAFE_CONFIG:            75,
    MSP_SET_FAILSAFE_CONFIG:        76,
    MSP_RXFAIL_CONFIG:              77,
    MSP_SET_RXFAIL_CONFIG:          78,
    MSP_SDCARD_SUMMARY:             79,
    MSP_BLACKBOX_CONFIG:            80,
    MSP_SET_BLACKBOX_CONFIG:        81,
    MSP_TRANSPONDER_CONFIG:         82,
    MSP_SET_TRANSPONDER_CONFIG:     83,
    MSP_OSD_CONFIG:                 84,
    MSP_SET_OSD_CONFIG:             85,
    MSP_OSD_CHAR_READ:              86,
    MSP_OSD_CHAR_WRITE:             87,
//  MSP_VTX_CONFIG:                 88,
//  MSP_SET_VTX_CONFIG:             89,
    MSP_ADVANCED_CONFIG:            90,
    MSP_SET_ADVANCED_CONFIG:        91,
    MSP_FILTER_CONFIG:              92,
    MSP_SET_FILTER_CONFIG:          93,
    MSP_PID_PROFILE:                94,
    MSP_SET_PID_PROFILE:            95,
    MSP_SENSOR_CONFIG:              96,
    MSP_SET_SENSOR_CONFIG:          97,
    //MSP_SPECIAL_PARAMETERS:         98, // DEPRECATED
    MSP_ARMING_DISABLE:             99,
    //MSP_SET_SPECIAL_PARAMETERS:     99, // DEPRECATED
    //MSP_IDENT:                      100, // DEPRECTED
    MSP_STATUS:                     101,
    MSP_RAW_IMU:                    102,
    MSP_SERVO:                      103,
    MSP_MOTOR:                      104,
    MSP_RC:                         105,
    MSP_RAW_GPS:                    106,
    MSP_COMP_GPS:                   107,
    MSP_ATTITUDE:                   108,
    MSP_ALTITUDE:                   109,
    MSP_ANALOG:                     110,
    MSP_RC_TUNING:                  111,
    MSP_PID_TUNING:                 112,
    MSP_RC_COMMAND:                 113,
    MSP_RX_CHANNELS:                114,

    MSP_BOXNAMES:                   116,
    MSP_PIDNAMES:                   117,
    MSP_WP:                         118, // Not used
    MSP_BOXIDS:                     119,
    MSP_SERVO_CONFIGURATIONS:       120,
    MSP_ESC_SENSOR_CONFIG:          123,
    MSP_MOTOR_3D_CONFIG:            124,
    MSP_SENSOR_ALIGNMENT:           126,
    MSP_LED_STRIP_MODECOLOR:        127,

    MSP_VOLTAGE_METERS:             128,
    MSP_CURRENT_METERS:             129,
    MSP_BATTERY_STATE:              130,
    MSP_MOTOR_CONFIG:               131,
    MSP_GPS_CONFIG:                 132,
// Removed:   MSP_COMPASS_CONFIG:             133,
    MSP_GPS_RESCUE:                 135,

//  MSP_VTXTABLE_BAND:              137,
//  MSP_VTXTABLE_POWERLEVEL:        138,

    MSP_MOTOR_TELEMETRY:            139,

    MSP_HELI_CONFIG:                140,
    MSP_SET_HELI_CONFIG:            141,
    MSP_GOVERNOR_CONFIG:            142,
    MSP_SET_GOVERNOR_CONFIG:        143,
    MSP_RPM_FILTER:                 144,
    MSP_SET_RPM_FILTER:             145,
    MSP_RESCUE_PROFILE:             146,
    MSP_SET_RESCUE_PROFILE:         147,
    MSP_GOVERNOR_PROFILE:           148,
    MSP_SET_GOVERNOR_PROFILE:       149,
    MSP_LED_STRIP_SETTINGS:         150,
    MSP_SET_LED_STRIP_SETTINGS:     151,
    MSP_BUS_SERVO_CONFIG:           152,
    MSP_SET_BUS_SERVO_CONFIG:       153,
    MSP_RPM_FILTER_V2:              154,
    MSP_SET_RPM_FILTER_V2:          155,

    MSP_UID:                        160,
    MSP_SET_XACT_SCAN:              161,
    MSP_XACT_PARAMS:                162,
    MSP_SET_XACT_PARAMS:            163,
    MSP_GPS_SV_INFO:                164,
    MSP_XACT_SERVO_LIST:            165,

    MSP_FREQ_SENSOR_STATUS:         168,

    MSP_MIXER_INPUTS:               170,
    MSP_SET_MIXER_INPUT:            171,
    MSP_MIXER_RULES:                172,
    MSP_SET_MIXER_RULE:             173,
    MSP_GET_MIXER_INPUT:            174,
    MSP_BATTERY_PROFILE:            175,
    MSP_SET_BATTERY_PROFILE:        176,

    MSP_DISPLAYPORT:                182,

    MSP_COPY_PROFILE:               183,

    MSP_BEEPER_CONFIG:              184,
    MSP_SET_BEEPER_CONFIG:          185,

    MSP_MIXER_OVERRIDE:             190,
    MSP_SET_MIXER_OVERRIDE:         191,
    MSP_SERVO_OVERRIDE:             192,
    MSP_SET_SERVO_OVERRIDE:         193,
    MSP_MOTOR_OVERRIDE:             194,
    MSP_SET_MOTOR_OVERRIDE:         195,

    MSP_SET_RAW_RC:                 200,
    MSP_SET_RAW_GPS:                201, // Not used
    MSP_SET_PID_TUNING:             202,
    //MSP_SET_BOX:                    203, // DEPRECATED
    MSP_SET_RC_TUNING:              204,
    MSP_ACC_CALIBRATION:            205,
    MSP_MAG_CALIBRATION:            206,

    MSP_RESET_CONF:                 208,
    MSP_SET_WP:                     209, // Not used
    MSP_SELECT_SETTING:             210,
    MSP_SET_HEADING:                211, // Not used
    MSP_SET_SERVO_CONFIGURATION:    212,
    MSP_SET_MOTOR:                  214,
    MSP_SET_ESC_SENSOR_CONFIG:      216,
    MSP_ESC_PARAMETERS:             217,
    MSP_SET_ESC_PARAMETERS:         218,
    MSP_SET_RESET_CURR_PID:         219,
    MSP_SET_SENSOR_ALIGNMENT:       220,
    MSP_SET_LED_STRIP_MODECOLOR:    221,
    MSP_SET_MOTOR_CONFIG:           222,
    MSP_SET_GPS_CONFIG:             223,
// Removed:    MSP_SET_COMPASS_CONFIG:         224,
    MSP_SET_GPS_RESCUE:             225,

//  MSP_SET_VTXTABLE_BAND:          227,
//  MSP_SET_VTXTABLE_POWERLEVEL:    228,

    MSP_MULTIPLE_MSP:               230,

    MSP_MODE_RANGES_EXTRA:          238,
    MSP_SET_ACC_TRIM:               239,
    MSP_ACC_TRIM:                   240,
    MSP_SERVO_MIX_RULES:            241,
    MSP_SET_SERVO_MIX_RULE:         242, // Not used
    MSP_SET_4WIF_ESC_FWD_PROG:      244,
    MSP_SET_4WAY_IF:                245, // Not used
    MSP_SET_RTC:                    246,
    MSP_RTC:                        247, // Not used
    MSP_SET_BOARD_INFO:             248, // Not used
    MSP_SET_SIGNATURE:              249, // Not used

    MSP_EEPROM_WRITE:               250,
    MSP_DEBUGMSG:                   253, // Not used
    MSP_DEBUG:                      254,

    // MSPv2 Betaflight specific
    MSP2_BETAFLIGHT_BIND:               0x3000,
    MSP2_MOTOR_OUTPUT_REORDERING:       0x3001,
    MSP2_SET_MOTOR_OUTPUT_REORDERING:   0x3002,
    MSP2_SEND_DSHOT_COMMAND:            0x3003,
//  MSP2_GET_VTX_DEVICE_STATUS:         0x3004,
    MSP2_SMARTFUEL_CONFIG:              0x4000,
    MSP2_SET_SMARTFUEL_CONFIG:          0x4001,

    MSP2_GET_CRSF_SENSORS_STATUS:       0x5F0B,

    // action: 0 = poll only, 1 = (re)start a scan, 2 = stop/cancel - cycles
    // the live wiring options for the already-configured protocol and reports
    // which combo (if any) works. RX: serialrx_inverted/halfDuplex/pinSwap.
    // ESC telemetry: halfDuplex/pinSwap (no `inverted` - it never inverts).
    MSP2_ESC_SENSOR_TRIAL:              0x5F0C,
    MSP2_RX_SERIAL_TRIAL:               0x5F12,
    // action: 0 = poll only, 1 = (re)start - detects the board alignment
    // from a level baseline followed by a tail lift.
    MSP2_BOARD_AUTO_ALIGN:              0x5F13,
    // action: 0 = read, 1 = tail pin to SERVO 4, 2 = tail pin to MOTOR 2.
    // Replies where the pin is and the result (see tail_motor.js).
    MSP2_TAIL_MOTOR_OUTPUT:             0x5F14,
    MSP2_GET_FBUS_SENSORS:              0x5F07,
    MSP2_CLEAR_FBUS_SENSORS:            0x5F08,
    MSP2_GET_FBUS_MASTER_CONFIG:        0x5F09,
    MSP2_SET_FBUS_MASTER_CONFIG:        0x5F0A,
    // 0x5F15: 0x5F0B-0x5F14 are taken upstream and by open PRs.
    MSP2_GET_FBUS_SENSORS_STATUS:       0x5F15,
    // SRXL2 ESC settings (firmware #537): telemetry interval, motor 2 channel.
    MSP2_GET_SRXL2_ESC_CONFIG:          0x5F16,
    MSP2_SET_SRXL2_ESC_CONFIG:          0x5F17,
    // AUX channel names (aux_names.js). 0x5F18-0x5F19 are claimed by an open PR.
    MSP2_GET_AUX_CHANNEL_NAMES:         0x5F1A,
    MSP2_SET_AUX_CHANNEL_NAME:          0x5F1B,
};
