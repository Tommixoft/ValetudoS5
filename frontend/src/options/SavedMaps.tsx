import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Grid2,
    IconButton,
    Skeleton,
    TextField,
    Tooltip,
    Typography
} from "@mui/material";
import {
    AccessTime as TimeIcon,
    Bookmarks as SavedMapsIcon,
    Delete as DeleteIcon,
    Edit as RenameIcon,
    Restore as RestoreIcon
} from "@mui/icons-material";
import {useSnackbar} from "notistack";
import React from "react";
import {Link} from "react-router-dom";
import {
    SavedMap,
    useDeleteSavedMapMutation,
    useRenameSavedMapMutation,
    useRestoreSavedMapMutation,
    useSaveCurrentMapMutation,
    useSavedMapsPropertiesQuery,
    useSavedMapsQuery
} from "../api";
import ConfirmationDialog from "../components/ConfirmationDialog";
import DetailPageHeaderRow from "../components/DetailPageHeaderRow";
import PaperContainer from "../components/PaperContainer";
import {SavedMapsHelp} from "./res/SavedMapsHelp";

const NameDialog: React.FunctionComponent<{
    title: string,
    initialName: string,
    maxLength: number,
    onSave: (name: string) => void,
    onClose: () => void
}> = ({
    title,
    initialName,
    maxLength,
    onSave,
    onClose
}) => {
    const [name, setName] = React.useState(initialName);
    const trimmedName = name.trim();

    return (
        <Dialog open={true} onClose={onClose} fullWidth maxWidth="xs">
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    onSave(trimmedName);
                    onClose();
                }}
            >
                <DialogTitle>{title}</DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        fullWidth
                        variant="standard"
                        label="Name"
                        value={name}
                        onChange={(e) => {
                            setName(e.target.value.substring(0, maxLength));
                        }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button type="submit" disabled={trimmedName.length === 0}>Save</Button>
                </DialogActions>
            </form>
        </Dialog>
    );
};

const SavedMapRow: React.FunctionComponent<{
    savedMap: SavedMap,
    maxNameLength: number
}> = ({
    savedMap,
    maxNameLength
}) => {
    const {enqueueSnackbar} = useSnackbar();
    const {mutate: restoreMap, isPending: isRestoring} = useRestoreSavedMapMutation();
    const {mutate: renameMap, isPending: isRenaming} = useRenameSavedMapMutation();
    const {mutate: deleteMap, isPending: isDeleting} = useDeleteSavedMapMutation();

    const [restoreDialogOpen, setRestoreDialogOpen] = React.useState(false);
    const [renameDialogOpen, setRenameDialogOpen] = React.useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);

    const isBusy = isRestoring || isRenaming || isDeleting;

    return (
        <Grid2 container spacing={1} alignItems="center" sx={{pt: 2, pb: 2}}>
            <Grid2 size={{xs: 12, sm: "grow"}}>
                <Typography sx={{overflowWrap: "anywhere"}}>{savedMap.name}</Typography>
                <Typography variant="body2" color="textSecondary">
                    {new Date(savedMap.timestamp).toLocaleString()}
                </Typography>
            </Grid2>
            <Grid2>
                <Button
                    variant="outlined"
                    startIcon={<RestoreIcon/>}
                    loading={isRestoring}
                    loadingPosition="start"
                    disabled={isBusy}
                    onClick={() => {
                        setRestoreDialogOpen(true);
                    }}
                >
                    Restore
                </Button>
                <Tooltip title="Rename">
                    <span>
                        <IconButton
                            aria-label="Rename"
                            disabled={isBusy}
                            onClick={() => {
                                setRenameDialogOpen(true);
                            }}
                        >
                            <RenameIcon/>
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip title="Delete">
                    <span>
                        <IconButton
                            aria-label="Delete"
                            disabled={isBusy}
                            onClick={() => {
                                setDeleteDialogOpen(true);
                            }}
                        >
                            <DeleteIcon/>
                        </IconButton>
                    </span>
                </Tooltip>
            </Grid2>

            <ConfirmationDialog
                title="Restore map?"
                text={`"${savedMap.name}" will replace the current map, including its virtual walls and no-go zones. If you still need the current map, save it first.`}
                open={restoreDialogOpen}
                onClose={() => {
                    setRestoreDialogOpen(false);
                }}
                onAccept={() => {
                    restoreMap(savedMap.id, {
                        onSuccess: () => {
                            enqueueSnackbar(`Restored "${savedMap.name}"`, {variant: "success"});
                        }
                    });
                }}
            />
            {
                renameDialogOpen &&
                <NameDialog
                    title="Rename map"
                    initialName={savedMap.name}
                    maxLength={maxNameLength}
                    onSave={(name) => {
                        renameMap({id: savedMap.id, name: name});
                    }}
                    onClose={() => {
                        setRenameDialogOpen(false);
                    }}
                />
            }
            <ConfirmationDialog
                title="Delete map?"
                text={`Do you really want to delete "${savedMap.name}"? Timers that restore it will stop working.`}
                open={deleteDialogOpen}
                onClose={() => {
                    setDeleteDialogOpen(false);
                }}
                onAccept={() => {
                    deleteMap(savedMap.id);
                }}
            />
        </Grid2>
    );
};

const SavedMaps = (): React.ReactElement => {
    const {data: savedMaps, isError: savedMapsError, isFetching: savedMapsFetching, refetch: refetchSavedMaps} = useSavedMapsQuery();
    const {data: properties, isError: propertiesError} = useSavedMapsPropertiesQuery();
    const {mutate: saveCurrentMap, isPending: isSaving} = useSaveCurrentMapMutation();

    const [saveDialogOpen, setSaveDialogOpen] = React.useState(false);

    let content;
    if (savedMapsError || propertiesError) {
        content = <Typography color="error">Error loading saved maps</Typography>;
    } else if (savedMaps === undefined || properties === undefined) {
        content = <Skeleton height="12rem"/>;
    } else {
        const isLimitReached = savedMaps.length >= properties.maxSavedMaps;

        content = (
            <>
                <Grid2 container spacing={2} alignItems="center" sx={{pb: 2}}>
                    <Grid2>
                        <Button
                            variant="contained"
                            loading={isSaving}
                            disabled={isSaving || isLimitReached}
                            onClick={() => {
                                setSaveDialogOpen(true);
                            }}
                        >
                            Save current map
                        </Button>
                    </Grid2>
                    <Grid2 size="grow">
                        <Typography variant="body2" color="textSecondary">
                            {savedMaps.length} of {properties.maxSavedMaps} saved.
                            {isLimitReached && " Delete one to save another."}
                        </Typography>
                    </Grid2>
                </Grid2>
                {
                    savedMaps.length === 0 &&
                    <Typography sx={{pt: 2, textAlign: "center"}}>There are no saved maps yet.</Typography>
                }
                {savedMaps.map((savedMap) => {
                    return (
                        <React.Fragment key={savedMap.id}>
                            <Divider/>
                            <SavedMapRow savedMap={savedMap} maxNameLength={properties.maxNameLength}/>
                        </React.Fragment>
                    );
                })}
                {
                    savedMaps.length > 0 &&
                    <>
                        <Divider/>
                        <Button component={Link} to="/valetudo/timers" startIcon={<TimeIcon/>} sx={{mt: 2}}>
                            Restore automatically with a timer
                        </Button>
                    </>
                }
                {
                    saveDialogOpen &&
                    <NameDialog
                        title="Save current map"
                        initialName=""
                        maxLength={properties.maxNameLength}
                        onSave={saveCurrentMap}
                        onClose={() => {
                            setSaveDialogOpen(false);
                        }}
                    />
                }
            </>
        );
    }

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Saved Maps"
                        icon={<SavedMapsIcon/>}
                        helpText={SavedMapsHelp}
                        onRefreshClick={() => {
                            refetchSavedMaps().catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={savedMapsFetching}
                    />
                    <Box sx={{mt: 2}}>
                        {content}
                    </Box>
                </Box>
            </Grid2>
        </PaperContainer>
    );
};

export default SavedMaps;
