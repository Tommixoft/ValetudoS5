const CapabilityMqttHandle = require("./CapabilityMqttHandle");

const Commands = require("../common/Commands");
const ComponentType = require("../homeassistant/ComponentType");
const DataType = require("../homie/DataType");
const EntityCategory = require("../homeassistant/EntityCategory");
const InLineHassComponent = require("../homeassistant/components/InLineHassComponent");
const PropertyMqttHandle = require("../handles/PropertyMqttHandle");
const RechargeControlCapability = require("../../core/capabilities/RechargeControlCapability");
const stateAttrs = require("../../entities/state/attributes");

class RechargeControlCapabilityMqttHandle extends CapabilityMqttHandle {
    /**
     * @param {object} options
     * @param {import("../handles/RobotMqttHandle")} options.parent
     * @param {import("../MqttController")} options.controller MqttController instance
     * @param {import("../../core/ValetudoRobot")} options.robot
     * @param {import("../../core/capabilities/RechargeControlCapability")} options.capability
     */
    constructor(options) {
        super(Object.assign(options, {
            friendlyName: "Recharge control"
        }));
        this.capability = options.capability;

        const {dockLevels, resumeLevels} = this.capability.getProperties();

        this.registerSelect({
            topicName: "dock_level",
            friendlyName: "Recharge dock level",
            options: [DOCK_LEVEL_OFF, ...dockLevels.map(formatLevel)],
            icon: "mdi:battery-arrow-down",
            getter: async () => {
                const {dockLevel} = await this.capability.getState();

                return dockLevel === null ? DOCK_LEVEL_OFF : formatLevel(dockLevel);
            },
            setter: async (value) => {
                await this.capability.setLevels({dockLevel: value === DOCK_LEVEL_OFF ? null : parseInt(value)});
            },
            helpText: "This handle allows setting the battery level at which the robot returns to the dock during a cleanup."
        });
        this.registerSelect({
            topicName: "resume_level",
            friendlyName: "Recharge resume level",
            options: resumeLevels.map(formatLevel),
            icon: "mdi:battery-arrow-up",
            getter: async () => {
                return formatLevel((await this.capability.getState()).resumeLevel);
            },
            setter: async (value) => {
                await this.capability.setLevels({resumeLevel: parseInt(value)});
            },
            helpText: "This handle allows setting the battery level at which the robot continues the cleanup."
        });

        this.registerChild(
            new PropertyMqttHandle({
                parent: this,
                controller: this.controller,
                topicName: "status",
                friendlyName: "Recharge status",
                datatype: DataType.ENUM,
                format: Object.values(RechargeControlCapability.STATUS).join(","),
                getter: async () => {
                    return (await this.capability.getState()).status;
                },
                helpText: "This handle returns if a cleanup is currently interrupted to recharge."
            }).also((prop) => {
                this.controller.withHass((hass) => {
                    prop.attachHomeAssistantComponent(
                        new InLineHassComponent({
                            hass: hass,
                            robot: this.robot,
                            name: this.capability.getType() + "_status",
                            friendlyName: "Recharge status",
                            componentType: ComponentType.SENSOR,
                            autoconf: {
                                state_topic: prop.getBaseTopic(),
                                icon: "mdi:battery-charging",
                                entity_category: EntityCategory.DIAGNOSTIC
                            }
                        })
                    );
                });
            })
        );

        this.registerChild(
            new PropertyMqttHandle({
                parent: this,
                controller: this.controller,
                topicName: "continue",
                friendlyName: "Continue cleanup",
                datatype: DataType.ENUM,
                format: Commands.BASIC.PERFORM,
                setter: async () => {
                    await this.capability.continueCleanup();
                },
                helpText: "This handle continues an interrupted cleanup without waiting for the resume level."
            }).also((prop) => {
                this.controller.withHass((hass) => {
                    prop.attachHomeAssistantComponent(
                        new InLineHassComponent({
                            hass: hass,
                            robot: this.robot,
                            name: this.capability.getType() + "_continue",
                            friendlyName: "Continue cleanup",
                            componentType: ComponentType.BUTTON,
                            autoconf: {
                                command_topic: prop.getBaseTopic() + "/set",
                                payload_press: Commands.BASIC.PERFORM,
                                icon: "mdi:play-circle-outline"
                            }
                        })
                    );
                });
            })
        );
    }

    /**
     * @private
     * @param {object} options
     * @param {string} options.topicName
     * @param {string} options.friendlyName
     * @param {Array<string>} options.options
     * @param {string} options.icon
     * @param {() => Promise<string>} options.getter
     * @param {(value: string) => Promise<void>} options.setter
     * @param {string} options.helpText
     */
    registerSelect(options) {
        this.registerChild(
            new PropertyMqttHandle({
                parent: this,
                controller: this.controller,
                topicName: options.topicName,
                friendlyName: options.friendlyName,
                datatype: DataType.ENUM,
                format: options.options.join(","),
                getter: options.getter,
                setter: options.setter,
                helpText: options.helpText
            }).also((prop) => {
                this.controller.withHass((hass) => {
                    prop.attachHomeAssistantComponent(
                        new InLineHassComponent({
                            hass: hass,
                            robot: this.robot,
                            name: this.capability.getType() + "_" + options.topicName,
                            friendlyName: options.friendlyName,
                            componentType: ComponentType.SELECT,
                            autoconf: {
                                state_topic: prop.getBaseTopic(),
                                command_topic: prop.getBaseTopic() + "/set",
                                options: options.options,
                                icon: options.icon,
                                entity_category: EntityCategory.CONFIG
                            }
                        })
                    );
                });
            })
        );
    }

    getInterestingStatusAttributes() {
        return [{attributeClass: stateAttrs.StatusStateAttribute.name}];
    }
}

/**
 * @param {number} level
 * @returns {string}
 */
function formatLevel(level) {
    return `${level}%`;
}

const DOCK_LEVEL_OFF = "off";

RechargeControlCapabilityMqttHandle.OPTIONAL = false;

module.exports = RechargeControlCapabilityMqttHandle;
