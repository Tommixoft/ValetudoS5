import {Route} from "react-router";
import {Navigate, Routes} from "react-router-dom";
import BatteryHealth from "./BatteryHealth";
import Consumables from "./Consumables";
import ManualControl from "./ManualControl";
import TotalStatistics from "./TotalStatistics";
import React from "react";
import {Capability} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";

const RobotRouter = (): React.ReactElement => {
    const [batteryHealthSupported] = useCapabilitiesSupported(Capability.BatteryHealth);

    return (
        <Routes>
            {batteryHealthSupported && <Route path={"battery_health"} element={<BatteryHealth/>}/>}
            <Route path={"consumables"} element={<Consumables/>}/>
            <Route path={"manual_control"} element={<ManualControl/>}/>
            <Route path={"total_statistics"} element={<TotalStatistics/>}/>

            <Route path="*" element={<Navigate to="/" />} />
        </Routes>
    );
};

export default RobotRouter;
