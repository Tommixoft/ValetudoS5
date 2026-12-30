import {Capability, PresetSelectionState, PresetValue} from "./api";
import React, {ReactElement} from "react";
import {
    FanSpeedHighIcon,
    FanSpeedLowIcon,
    FanSpeedMaxIcon,
    FanSpeedMediumIcon,
    FanSpeedMinIcon,
    FanSpeedOffIcon,
    FanSpeedTurboIcon
} from "./components/CustomIcons";

const order: Array<PresetValue> = ["off", "min", "low", "medium", "high", "max", "turbo"];
export const sortPresets = (presets: PresetSelectionState["value"][]) => {
    return [...presets].sort((a, b) => {
        return order.indexOf(a) - order.indexOf(b);
    });
};
export const presetFriendlyNames: {[key in PresetValue]: string} = Object.freeze({
    "off": "Off",
    "min": "Min",
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "max": "Max",
    "turbo": "Turbo",

    "custom": "Custom"
});

export function getPresetIconOrLabel(capability: Capability, preset: PresetValue, style?: React.CSSProperties): ReactElement | string {
    switch (capability) {
        case Capability.FanSpeedControl:
            switch (preset) {
                case "off":
                    return <FanSpeedOffIcon style={style}/>;
                case "min":
                    return <FanSpeedMinIcon style={style}/>;
                case "low":
                    return <FanSpeedLowIcon style={style}/>;
                case "medium":
                    return <FanSpeedMediumIcon style={style}/>;
                case "high":
                    return <FanSpeedHighIcon style={style}/>;
                case "max":
                    return <FanSpeedMaxIcon style={style}/>;
                case "turbo":
                    return <FanSpeedTurboIcon style={style}/>;
                default:
                    return presetFriendlyNames[preset];

            }
        default:
            return presetFriendlyNames[preset];
    }
}
