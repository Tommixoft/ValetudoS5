import React from "react";
import {
    RestartAlt as ConfigRestoreIcon,
    Badge as FriendlyNameIcon,
    Equalizer as StatisticsIcon,
} from "@mui/icons-material";
import {ListMenu} from "../components/list_menu/ListMenu";
import PaperContainer from "../components/PaperContainer";
import {
    Capability,
    useRestoreDefaultConfigurationMutation,
    useValetudoCustomizationsMutation,
    useValetudoCustomizationsQuery
} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";
import {ButtonListMenuItem} from "../components/list_menu/ButtonListMenuItem";
import {SpacerListMenuItem} from "../components/list_menu/SpacerListMenuItem";
import { TextEditModalListMenuItem } from "../components/list_menu/TextEditModalListMenuItem";
import { DuststreamingListMenuItem } from "../components/list_menu/DuststreamingListMenuItem";
import { ActivationListMenuItem } from "./ValetudoActivation";
import {isAprilFools} from "../utils";
import {LinkListMenuItem} from "../components/list_menu/LinkListMenuItem";


const ConfigRestoreButtonListMenuItem = (): React.ReactElement => {
    const {
        mutate: restoreDefaultConfiguration,
        isPending: restoreDefaultConfigurationIsExecuting
    } = useRestoreDefaultConfigurationMutation();

    return (
        <ButtonListMenuItem
            primaryLabel="Restore Default Configuration"
            secondaryLabel="This will only affect Valetudo"
            icon={<ConfigRestoreIcon/>}
            buttonLabel="Go"
            buttonColor={"error"}
            confirmationDialog={{
                title: "Restore default Valetudo configuration?",
                body: "Are you sure that you want to restore the default configuration? This will not affect Wi-Fi settings, Map data etc."
            }}
            action={() => {
                restoreDefaultConfiguration();
            }}
            actionLoading={restoreDefaultConfigurationIsExecuting}
        />
    );
};

const FriendlyNameEditModalListMenuItem = (): React.ReactElement => {
    const {
        data: valetudoCustomizations,
        isPending: valetudoCustomizationsPending,
    } = useValetudoCustomizationsQuery();
    const {
        mutate: updateValetudoCustomizations,
        isPending: valetudoCustomizationsUpdating
    } = useValetudoCustomizationsMutation();

    const description = "Set a custom friendly name for Network Advertisement, MQTT etc.";
    let secondaryLabel = description;

    if (valetudoCustomizations && valetudoCustomizations.friendlyName !== "") {
        secondaryLabel = valetudoCustomizations.friendlyName;
    }

    return (
        <TextEditModalListMenuItem
            isLoading={valetudoCustomizationsPending || valetudoCustomizationsUpdating}
            value={valetudoCustomizations?.friendlyName ?? ""}

            dialog={{
                title: "Custom Friendly Name",
                description: description,

                validatingTransformer: (newValue: string) => {
                    return newValue.replace(/[^a-zA-Z0-9 -]/g, "").slice(0,24);
                },
                onSave: (newValue: string) => {
                    updateValetudoCustomizations({
                        friendlyName: newValue
                    });
                }
            }}

            icon={<FriendlyNameIcon/>}
            primaryLabel={"Custom Friendly Name"}
            secondaryLabel={secondaryLabel}
        />
    );
};

const ValetudoOptions = (): React.ReactElement => {
    const [duststreamingCapabilitySupported] = useCapabilitiesSupported(
        Capability.Duststreaming,
    );

    const listItems = React.useMemo(() => {
        const items = [
            <ConfigRestoreButtonListMenuItem key={"configRestoreAction"}/>,
            <SpacerListMenuItem key={"spacer0"}/>,
            <FriendlyNameEditModalListMenuItem key={"friendlyName"}/>,
            <LinkListMenuItem
                key={"analytics"}
                url="/options/valetudo/analytics"
                primaryLabel="Analytics"
                secondaryLabel="Learn how we use your data"
                icon={<StatisticsIcon />}
            />,
        ];

        if (duststreamingCapabilitySupported) {
            items.push(
                <SpacerListMenuItem key={"spacer1"}/>,
                <DuststreamingListMenuItem key={"duststreaming"}/>
            );
        }

        if (isAprilFools) {
            items.unshift(
                <ActivationListMenuItem key={"activation"}/>,
                <SpacerListMenuItem key={"spacer2"}/>
            );
        }

        return items;
    }, [duststreamingCapabilitySupported]);

    return (
        <PaperContainer>
            <ListMenu
                primaryHeader={"Valetudo Options"}
                secondaryHeader={"Tunables and actions provided by Valetudo"}
                listItems={listItems}
            />
        </PaperContainer>
    );
};

export default ValetudoOptions;
