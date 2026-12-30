import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    Box,
    FormControlLabel,
    Skeleton,
    Switch,
    Typography,
} from "@mui/material";
import {
    Capability,
    sendHighResolutionManualControlInteraction,
    useHighResolutionManualControlStateQuery,
    useHighResolutionManualControlInteraction,
    HighResolutionManualControlInteraction,
} from "../api";
import { useCapabilitiesSupported } from "../CapabilitiesProvider";
import PaperContainer from "../components/PaperContainer";
import { VirtualControllerProvider, InputMode, MovementCommandSender, useVirtualController } from "./manual_control/VirtualController";
import { MovementSampler } from "./manual_control/MovementSampler";
import { InputModeToggle } from "./manual_control/InputModeToggle";
import { KeyboardInput } from "./manual_control/KeyboardInput";
import { DPadInput } from "./manual_control/DPadInput";
import { ControllerVisual } from "./manual_control/ControllerVisual";

function ModeSwitchReset({ mode }: { mode: InputMode }) {
    const { resetState } = useVirtualController();
    const prevMode = useRef(mode);
    useEffect(() => {
        if (prevMode.current !== mode) {
            prevMode.current = mode;
            resetState();
        }
    }, [mode, resetState]);
    return null;
}

const HighResolutionControlToggle = () => {
    const {
        data: manualControlState,
        isPending: manualControlStatePending,
    } = useHighResolutionManualControlStateQuery();
    const { mutate: sendInteraction, isPending: toggleInteracting } = useHighResolutionManualControlInteraction();

    return (
        <FormControlLabel
            control={
                <Switch
                    checked={manualControlState?.enabled || false}
                    disabled={manualControlStatePending || toggleInteracting}
                    onChange={(e) => {
                        sendInteraction({
                            action: e.target.checked ? "enable" : "disable",
                        });
                    }}
                />
            }
            label="Enable manual control"
            style={{ marginLeft: 0 }}
        />
    );
};

const HighResolutionMovementControls = () => {
    const {
        data: manualControlState,
        isPending: manualControlStatePending,
    } = useHighResolutionManualControlStateQuery();

    const controlsEnabled = !manualControlStatePending && !!manualControlState?.enabled;
    const [inputMode, setInputMode] = useState<InputMode>("joystick");

    const controllerSender: MovementCommandSender = useCallback(async (vector) => {
        await sendHighResolutionManualControlInteraction({
            action: "move",
            vector: vector,
        } as HighResolutionManualControlInteraction);
    }, []);

    return (
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <InputModeToggle mode={inputMode} onChange={setInputMode} />

            <VirtualControllerProvider>
                <Box sx={{ minHeight: 240, display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <MovementSampler enabled={controlsEnabled} sendMoveCommand={controllerSender} />
                    <ModeSwitchReset mode={inputMode} />
                    <ControllerVisual mode={inputMode} enabled={controlsEnabled} />

                    {inputMode === "keyboard" && (
                        <KeyboardInput enabled={controlsEnabled} />
                    )}
                    {inputMode === "dpad" && <DPadInput enabled={controlsEnabled} />}
                </Box>
            </VirtualControllerProvider>
        </Box>
    );
};

const HighResolutionManualControlInternal: React.FunctionComponent = (): React.ReactElement => {
    const { isPending: stateLoading, isError: stateError } = useHighResolutionManualControlStateQuery();

    return (
        <Box>
            {stateLoading ? (
                <Skeleton height={"12rem"} />
            ) : (
                <>
                    {stateError && <Typography color="error">Error loading manual controls</Typography>}
                    <Box sx={{ display: "flex", justifyContent: "center", mb: 3 }}>
                        <HighResolutionControlToggle />
                    </Box>
                    <HighResolutionMovementControls />
                </>
            )}
        </Box>
    );
};

const ManualControl = (): React.ReactElement => {
    const [manualControlSupported] = useCapabilitiesSupported(Capability.HighResolutionManualControl);

    return (
        <PaperContainer
            paperStyle={{userSelect: "none"} as React.CSSProperties}
            containerSx={{
                display: "flex",
                flexDirection: "column",
                flex: "0 1 auto",
                maxHeight: "100%",
                minHeight: 0,
            }}
            paperSx={{
                display: "flex",
                flexDirection: "column",
                flex: "0 1 auto",
                maxHeight: "100%",
                minHeight: 0,
                overflow: "hidden",
            }}
        >
            <Box sx={{flexShrink: 0}}>
                {
                    manualControlSupported ?
                        <HighResolutionManualControlInternal /> :
                        <Typography color="error">This robot does not support manual control.</Typography>
                }
            </Box>
        </PaperContainer>
    );
};

export default ManualControl;
