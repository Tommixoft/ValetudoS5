import {Button, Grid2, Typography} from "@mui/material";
import {BatteryChargingFull as RechargeIcon} from "@mui/icons-material";
import React from "react";
import {RechargeState, useRechargeCommandMutation, useRechargeStateQuery} from "../api";
import ControlsCard from "./ControlsCard";

const getStatusText = ({status, resumeLevel}: RechargeState): string => {
    switch (status) {
        case "returning":
            return `Returning to the dock. The cleanup continues at ${resumeLevel}%`;
        case "waiting":
            return "The cleanup continues after the do not disturb time";
        default:
            return `The cleanup continues at ${resumeLevel}%`;
    }
};

const Recharge = (): React.ReactElement | null => {
    const {data: rechargeState} = useRechargeStateQuery(true);
    const {mutate: sendCommand, isPending: commandExecuting} = useRechargeCommandMutation();

    if (rechargeState === undefined || rechargeState.status === "none") {
        return null;
    }

    return (
        <ControlsCard icon={RechargeIcon} title="Recharging" pending={commandExecuting}>
            <Typography variant="body2" sx={{mb: 1.5}}>
                {getStatusText(rechargeState)}
            </Typography>
            <Grid2 container spacing={1}>
                <Grid2 size="grow">
                    <Button
                        fullWidth
                        variant="contained"
                        disabled={commandExecuting || rechargeState.status === "returning"}
                        onClick={() => {
                            sendCommand("continue");
                        }}
                    >
                        Continue now
                    </Button>
                </Grid2>
                <Grid2 size="grow">
                    <Button
                        fullWidth
                        variant="outlined"
                        disabled={commandExecuting}
                        onClick={() => {
                            sendCommand("cancel");
                        }}
                    >
                        Stay docked
                    </Button>
                </Grid2>
            </Grid2>
        </ControlsCard>
    );
};

export default Recharge;
