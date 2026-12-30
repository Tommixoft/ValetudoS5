import {
    Box,
    Divider,
    FormControlLabel,
    Grid2,
    MenuItem,
    Skeleton,
    Switch,
    TextField,
    Typography
} from "@mui/material";
import {Tune as SettingsIcon} from "@mui/icons-material";
import React from "react";
import {
    PresetValue,
    Segment,
    SegmentCleaningSettings as Settings,
    SegmentCleaningSettingsProperties,
    useSegmentCleaningSettingsMutation,
    useSegmentCleaningSettingsPropertiesQuery,
    useSegmentCleaningSettingsQuery,
    useSegmentsQuery
} from "../api";
import DetailPageHeaderRow from "../components/DetailPageHeaderRow";
import PaperContainer from "../components/PaperContainer";
import {presetFriendlyNames, sortPresets} from "../presetUtils";
import {SegmentCleaningSettingsHelp} from "./res/SegmentCleaningSettingsHelp";

const DEFAULT_FAN_SPEED = "default";

const SegmentRow: React.FunctionComponent<{
    segment: Segment,
    settings: Settings["segments"][string],
    properties: SegmentCleaningSettingsProperties,
    disabled: boolean,
    onChange: (settings: Settings["segments"][string]) => void
}> = ({
    segment,
    settings,
    properties,
    disabled,
    onChange
}) => {
    return (
        <Grid2 container spacing={2} alignItems="center" sx={{pt: 2, pb: 2}}>
            <Grid2 size={{xs: 12, sm: 4}}>
                <Typography>{segment.name ?? `Room ${segment.id}`}</Typography>
            </Grid2>
            <Grid2 size={{xs: 6, sm: 4}}>
                <TextField
                    select
                    fullWidth
                    size="small"
                    label="Fan speed"
                    value={settings.fanSpeed ?? DEFAULT_FAN_SPEED}
                    disabled={disabled}
                    onChange={(e) => {
                        onChange({
                            ...settings,
                            fanSpeed: e.target.value === DEFAULT_FAN_SPEED ? undefined : e.target.value as PresetValue
                        });
                    }}
                >
                    <MenuItem value={DEFAULT_FAN_SPEED}>Default</MenuItem>
                    {sortPresets(properties.fanSpeeds).map((fanSpeed) => {
                        return <MenuItem key={fanSpeed} value={fanSpeed}>{presetFriendlyNames[fanSpeed]}</MenuItem>;
                    })}
                </TextField>
            </Grid2>
            <Grid2 size={{xs: 6, sm: 4}}>
                <TextField
                    select
                    fullWidth
                    size="small"
                    label="Cleanings"
                    value={settings.iterations ?? 1}
                    disabled={disabled}
                    onChange={(e) => {
                        onChange({
                            ...settings,
                            iterations: Number(e.target.value)
                        });
                    }}
                >
                    {Array.from({length: properties.maxIterations}, (_, i) => i + 1).map((iterations) => {
                        return <MenuItem key={iterations} value={iterations}>{iterations}</MenuItem>;
                    })}
                </TextField>
            </Grid2>
        </Grid2>
    );
};

const SegmentCleaningSettings = (): React.ReactElement => {
    const {data: segments, isError: segmentsError, isFetching: segmentsFetching, refetch: refetchSegments} = useSegmentsQuery();
    const {data: settings, isError: settingsError, isFetching: settingsFetching, refetch: refetchSettings} = useSegmentCleaningSettingsQuery();
    const {data: properties, isError: propertiesError} = useSegmentCleaningSettingsPropertiesQuery();
    const {mutate: updateSettings, isPending: settingsUpdating} = useSegmentCleaningSettingsMutation();

    let content;
    if (segmentsError || settingsError || propertiesError) {
        content = <Typography color="error">Error loading room settings</Typography>;
    } else if (segments === undefined || settings === undefined || properties === undefined) {
        content = <Skeleton height="12rem"/>;
    } else if (segments.length === 0) {
        content = <Typography sx={{textAlign: "center"}}>The current map has no rooms.</Typography>;
    } else {
        content = (
            <>
                <FormControlLabel
                    control={
                        <Switch
                            checked={settings.enabled}
                            disabled={settingsUpdating}
                            onChange={(e) => {
                                updateSettings({...settings, enabled: e.target.checked});
                            }}
                        />
                    }
                    label="Use room settings"
                />
                {segments.map((segment) => {
                    return (
                        <React.Fragment key={segment.id}>
                            <Divider/>
                            <SegmentRow
                                segment={segment}
                                settings={settings.segments[segment.id] ?? {}}
                                properties={properties}
                                disabled={settingsUpdating || !settings.enabled}
                                onChange={(segmentSettings) => {
                                    updateSettings({
                                        ...settings,
                                        segments: {...settings.segments, [segment.id]: segmentSettings}
                                    });
                                }}
                            />
                        </React.Fragment>
                    );
                })}
            </>
        );
    }

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Room Settings"
                        icon={<SettingsIcon/>}
                        helpText={SegmentCleaningSettingsHelp}
                        onRefreshClick={() => {
                            Promise.all([refetchSegments(), refetchSettings()]).catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={segmentsFetching || settingsFetching}
                    />
                    <Box sx={{mt: 1}}>
                        {content}
                    </Box>
                </Box>
            </Grid2>
        </PaperContainer>
    );
};

export default SegmentCleaningSettings;
