import {Grid2} from "@mui/material";
import {Capability} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";
import BasicControls from "./BasicControls";
import PresetSelectionControl from "./PresetSelection";
import RobotStatus from "./RobotStatus";
import CurrentStatistics from "./CurrentStatistics";
import Recharge from "./Recharge";
import {FanSpeedMediumIcon} from "../components/CustomIcons";
import React from "react";


const ControlsBody = (): React.ReactElement => {
    const [
        basicControls,
        fanSpeed,
        currentStatistics,
        rechargeControl,
    ] = useCapabilitiesSupported(
        Capability.BasicControl,
        Capability.FanSpeedControl,
        Capability.CurrentStatistics,
        Capability.RechargeControl
    );

    return (
        <Grid2 container spacing={1.5} direction="column" sx={{userSelect: "none"}}>
            {basicControls && <BasicControls />}

            <RobotStatus />

            {rechargeControl && <Recharge/>}

            {fanSpeed && (
                <PresetSelectionControl
                    capability={Capability.FanSpeedControl}
                    label="Fan"
                    icon={
                        <FanSpeedMediumIcon
                            fontSize="small"
                        />
                    }
                />
            )}

            {currentStatistics && <CurrentStatistics/>}
        </Grid2>
    );
};

export default ControlsBody;
