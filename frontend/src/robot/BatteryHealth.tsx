import {
    Box,
    Button,
    Grid2,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Tooltip,
    Typography
} from "@mui/material";
import {BatteryStd as BatteryIcon} from "@mui/icons-material";
import React from "react";
import {BatteryMeasurement, useBatteryHealthQuery, useBatteryHealthResetMutation} from "../api";
import {darkPalette} from "../colors";
import ConfirmationDialog from "../components/ConfirmationDialog";
import DetailPageHeaderRow from "../components/DetailPageHeaderRow";
import PaperContainer from "../components/PaperContainer";
import {presetFriendlyNames} from "../presetUtils";
import {BatteryHealthHelp} from "./res/BatteryHealthHelp";
import style from "./BatteryHealth.module.css";

const MAX_SHOWN_BARS = 30;

const getMinutes = (measurement: BatteryMeasurement): number => {
    return measurement.duration / 60 / measurement.batteryUsed * 10;
};

const getArea = (measurement: BatteryMeasurement): number => {
    return measurement.area / 10000 / measurement.batteryUsed * 10;
};

const getFanSpeedName = (measurement: BatteryMeasurement): string => {
    return measurement.fanSpeed === "mixed" ? "Mixed" : presetFriendlyNames[measurement.fanSpeed];
};

const formatDate = (measurement: BatteryMeasurement): string => {
    return new Date(measurement.timestamp).toLocaleDateString();
};

const Tile: React.FunctionComponent<{ label: string, value: string, hint: string }> = ({
    label,
    value,
    hint
}) => {
    return (
        <Grid2 size={{xs: 12, sm: 4}}>
            <Typography variant="body2" color="textSecondary">{label}</Typography>
            <Typography variant="h5">{value}</Typography>
            <Typography variant="caption" color="textSecondary">{hint}</Typography>
        </Grid2>
    );
};

const BatteryChart: React.FunctionComponent<{ measurements: Array<BatteryMeasurement> }> = ({
    measurements
}) => {
    const maxMinutes = Math.ceil(Math.max(...measurements.map(getMinutes)));

    return (
        <Box>
            <Typography variant="body2" color="textSecondary">Minutes of cleaning per 10% battery</Typography>
            <Box className={style.chart}>
                <Box className={style.axis}>
                    <Typography variant="caption" color="textSecondary">{maxMinutes}</Typography>
                    <Typography variant="caption" color="textSecondary">0</Typography>
                </Box>
                <Box className={style.bars} sx={{borderColor: "divider"}}>
                    {measurements.map((measurement) => {
                        return (
                            <Tooltip
                                key={measurement.timestamp}
                                title={`${formatDate(measurement)}: ${getMinutes(measurement).toFixed(1)} min, ${getArea(measurement).toFixed(1)} m² (${getFanSpeedName(measurement)})`}
                            >
                                <Box className={style.slot}>
                                    <Box
                                        className={style.bar}
                                        sx={{
                                            backgroundColor: darkPalette.lightBlue,
                                            height: `${getMinutes(measurement) / maxMinutes * 100}%`
                                        }}
                                    />
                                </Box>
                            </Tooltip>
                        );
                    })}
                </Box>
            </Box>
        </Box>
    );
};

const MeasurementsTable: React.FunctionComponent<{ measurements: Array<BatteryMeasurement> }> = ({
    measurements
}) => {
    return (
        <TableContainer sx={{maxHeight: "20rem"}}>
            <Table size="small" stickyHeader>
                <TableHead>
                    <TableRow>
                        <TableCell>Date</TableCell>
                        <TableCell align="right">Battery used</TableCell>
                        <TableCell align="right">Min per 10%</TableCell>
                        <TableCell align="right">m² per 10%</TableCell>
                        <TableCell>Fan</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {[...measurements].reverse().map((measurement) => {
                        return (
                            <TableRow key={measurement.timestamp}>
                                <TableCell>{formatDate(measurement)}</TableCell>
                                <TableCell align="right">{measurement.batteryUsed}%</TableCell>
                                <TableCell align="right">{getMinutes(measurement).toFixed(1)}</TableCell>
                                <TableCell align="right">{getArea(measurement).toFixed(1)}</TableCell>
                                <TableCell>{getFanSpeedName(measurement)}</TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </TableContainer>
    );
};

const formatChange = (change: number | null): string => {
    if (change === null) {
        return "–";
    }

    return `${change > 0 ? "+" : ""}${change}%`;
};

const BatteryHealth = (): React.ReactElement => {
    const [resetDialogOpen, setResetDialogOpen] = React.useState(false);
    const {
        data: batteryHealth,
        isPending: batteryHealthPending,
        isFetching: batteryHealthFetching,
        isError: batteryHealthError,
        refetch: refetchBatteryHealth
    } = useBatteryHealthQuery();
    const {mutate: resetBatteryHealth, isPending: resetting} = useBatteryHealthResetMutation();

    const content = React.useMemo(() => {
        if (batteryHealthError) {
            return <Typography color="error">Error loading battery health</Typography>;
        }
        if (batteryHealthPending || batteryHealth === undefined) {
            return <Skeleton height="12rem"/>;
        }
        if (batteryHealth.measurements.length === 0) {
            return (
                <Typography sx={{textAlign: "center"}}>
                    There are no measurements yet. The first one will appear after a cleanup that used at least 10% of the battery.
                </Typography>
            );
        }

        const latest = batteryHealth.measurements[batteryHealth.measurements.length - 1];

        return (
            <Grid2 container direction="column" spacing={3}>
                <Grid2 container spacing={2}>
                    <Tile
                        label="Area per 10% battery"
                        value={`${getArea(latest).toFixed(1)} m²`}
                        hint="Latest cleanup"
                    />
                    <Tile
                        label="Time per 10% battery"
                        value={`${getMinutes(latest).toFixed(1)} min`}
                        hint="Latest cleanup"
                    />
                    <Tile
                        label="Change"
                        value={formatChange(batteryHealth.change)}
                        hint={batteryHealth.change === null ? "Needs six cleanups with the same fan speed" : "Since the first cleanups"}
                    />
                </Grid2>
                <BatteryChart measurements={batteryHealth.measurements.slice(-MAX_SHOWN_BARS)}/>
                <MeasurementsTable measurements={batteryHealth.measurements}/>
                <Button
                    variant="outlined"
                    loading={resetting}
                    onClick={() => {
                        setResetDialogOpen(true);
                    }}
                    sx={{alignSelf: "flex-end"}}
                >
                    Battery replaced
                </Button>
            </Grid2>
        );
    }, [batteryHealth, batteryHealthPending, batteryHealthError, resetting]);

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Battery Health"
                        icon={<BatteryIcon/>}
                        helpText={BatteryHealthHelp}
                        onRefreshClick={() => {
                            refetchBatteryHealth().catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={batteryHealthFetching}
                    />
                    <Box sx={{mt: 2}}>
                        {content}
                    </Box>
                </Box>
            </Grid2>
            <ConfirmationDialog
                title="Delete all measurements?"
                text="Do this after replacing the battery, so that the new one is not compared with the old one."
                open={resetDialogOpen}
                onClose={() => {
                    setResetDialogOpen(false);
                }}
                onAccept={() => {
                    resetBatteryHealth(undefined);
                }}
            />
        </PaperContainer>
    );
};

export default BatteryHealth;
