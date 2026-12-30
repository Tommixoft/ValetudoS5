---
title: MQTT
category: Integrations
order: 20
---

# MQTT integration

To make your robot talk to your MQTT broker and integrate with home automation software, such as but not limited to
Home Assistant, openHAB and Node-RED, configure MQTT via Valetudo's web interface (Connectivity → MQTT connectivity).
On this page you can also find the exact topic to which to send commands to or from.

## Autodiscovery

See the specific integration pages for instructions on how to set up autodiscovery for your home automation software
platform:

- [Home Assistant](/pages/integrations/home-assistant-integration)

Other home automation software that follows the [Homie convention](https://homieiot.github.io/) should also be able to
automatically discover your Valetudo instance.

<div style="text-align: center;">
    <a href="https://homieiot.github.io" rel="noopener" target="_blank">
        <img src="../img/works-with-homie.svg" />
    </a>
    <br>
    <br>
</div>

## Custom integrations

If you're planning to use one of the home automation platforms listed above, this is all you need to know to get started.

If you're instead planning to do something more custom, in this document you will find a reference to all MQTT topics
provided by this software. Values such as `<TOPIC PREFIX>` and `<IDENTIFIER>` are those configured in the MQTT
settings page.

### Table of contents

 - [Robot](#robot)
   - [Capabilities](#capabilities)
     - [Basic control (`BasicControlCapability`)](#basiccontrolbasiccontrolcapability)
       - [Operation (`operation`)](#operationoperation)
     - [Carpet Mode (`CarpetModeControlCapability`)](#carpetmodecarpetmodecontrolcapability)
       - [Carpet Mode (`enabled`)](#carpetmodeenabled)
     - [Consumables monitoring (`ConsumableMonitoringCapability`)](#consumablesmonitoringconsumablemonitoringcapability)
       - [Consumable (minutes) (`<CONSUMABLE-MINUTES>`)](#consumableminutesconsumable-minutes)
       - [Consumable (percent) (`<CONSUMABLE-PERCENT>`)](#consumablepercentconsumable-percent)
       - [Reset the consumable (`<CONSUMABLE-MINUTES>/reset`)](#resettheconsumableconsumable-minutesreset)
       - [Reset the consumable (`<CONSUMABLE-PERCENT>/reset`)](#resettheconsumableconsumable-percentreset)
     - [Current Statistics (`CurrentStatisticsCapability`)](#currentstatisticscurrentstatisticscapability)
       - [Current Statistics Area (`area`)](#currentstatisticsareaarea)
       - [Current Statistics Time (`time`)](#currentstatisticstimetime)
     - [Fan control (`FanSpeedControlCapability`)](#fancontrolfanspeedcontrolcapability)
       - [Fan (`preset`)](#fanpreset)
     - [Go to location (`GoToLocationCapability`)](#gotolocationgotolocationcapability)
       - [Go to location (`go`)](#gotolocationgo)
     - [Locate (`LocateCapability`)](#locatelocatecapability)
       - [Locate (`locate`)](#locatelocate)
     - [Segment cleaning (`MapSegmentationCapability`)](#segmentcleaningmapsegmentationcapability)
       - [Clean segments (`clean`)](#cleansegmentsclean)
     - [Speaker volume control (`SpeakerVolumeControlCapability`)](#speakervolumecontrolspeakervolumecontrolcapability)
       - [Speaker volume (`value`)](#speakervolumevalue)
     - [Total Statistics (`TotalStatisticsCapability`)](#totalstatisticstotalstatisticscapability)
       - [Total Statistics Area (`area`)](#totalstatisticsareaarea)
       - [Total Statistics Count (`count`)](#totalstatisticscountcount)
       - [Total Statistics Time (`time`)](#totalstatisticstimetime)
     - [Wi-Fi configuration (`WifiConfigurationCapability`)](#wi-ficonfigurationwificonfigurationcapability)
       - [Frequency (`frequency`)](#frequencyfrequency)
       - [IP addresses (`ips`)](#ipaddressesips)
       - [Signal (`signal`)](#signalsignal)
       - [Wireless network (`ssid`)](#wirelessnetworkssid)
     - [Zone cleaning (`ZoneCleaningCapability`)](#zonecleaningzonecleaningcapability)
       - [Start zoned cleaning (`start`)](#startzonedcleaningstart)
   - [Map data](#mapdata)
     - [Map segments (`segments`)](#mapsegmentssegments)
     - [Raw map data (`map-data`)](#rawmapdatamap-data)
     - [Raw map data for Home Assistant (`map-data-hass`)](#rawmapdataforhomeassistantmap-data-hass)
   - [Status](#status)
     - [Battery state (`BatteryStateAttribute`)](#batterystatebatterystateattribute)
       - [Battery level (`level`)](#batterylevellevel)
       - [Battery status (`status`)](#batterystatusstatus)
     - [Vacuum status (`StatusStateAttribute`)](#vacuumstatusstatusstateattribute)
       - [Error description (`error_description`)](#errordescriptionerrordescription)
       - [Robot Error (`error`)](#roboterrorerror)
       - [Status (`status`)](#statusstatus)
       - [Status flag (`flag`)](#statusflagflag)
   - [Valetudo Events](#valetudoevents)
     - [Events (`valetudo_events`)](#eventsvaletudoevents)
     - [Interact with Events (`valetudo_events/interact`)](#interactwitheventsvaletudoeventsinteract)


### State attributes index

- [BatteryStateAttribute](#batterystatebatterystateattribute)
- [PresetSelectionStateAttribute](#fancontrolfanspeedcontrolcapability)
- [StatusStateAttribute](#vacuumstatusstatusstateattribute)


### Home Assistant components index

- [Battery level (`sensor.mqtt`)](#batterylevellevel)
- [Carpet Mode (`switch.mqtt`)](#carpetmodeenabled)
- [Consumable (minutes) (`sensor.mqtt`)](#consumableminutesconsumable-minutes)
- [Consumable (percent) (`sensor.mqtt`)](#consumablepercentconsumable-percent)
- [Current Statistics Area (`sensor.mqtt`)](#currentstatisticsareaarea)
- [Current Statistics Time (`sensor.mqtt`)](#currentstatisticstimetime)
- [Error (`sensor.mqtt`)](#vacuumstatusstatusstateattribute)
- [Events (`sensor.mqtt`)](#eventsvaletudoevents)
- [Fan (`select.mqtt`)](#fanpreset)
- [Map data (`camera.mqtt`)](#rawmapdataforhomeassistantmap-data-hass)
- [Map segments (`sensor.mqtt`)](#mapsegmentssegments)
- [Play locate sound (`button.mqtt`)](#locatelocate)
- [Reset &lt;CONSUMABLE-MINUTES&gt; Consumable (`button.mqtt`)](#resettheconsumableconsumable-minutesreset)
- [Reset &lt;CONSUMABLE-PERCENT&gt; Consumable (`button.mqtt`)](#resettheconsumableconsumable-percentreset)
- [Speaker volume (`number.mqtt`)](#speakervolumevalue)
- [Status Flag (`sensor.mqtt`)](#statusflagflag)
- [Total Statistics Area (`sensor.mqtt`)](#totalstatisticsareaarea)
- [Total Statistics Count (`sensor.mqtt`)](#totalstatisticscountcount)
- [Total Statistics Time (`sensor.mqtt`)](#totalstatisticstimetime)
- [Vacuum (`vacuum.mqtt`)](#robot)
- [Wi-Fi configuration (`sensor.mqtt`)](#wi-ficonfigurationwificonfigurationcapability)


# MQTT API reference

### Robot

*Device*

Home Assistant components controlled by this device:

- Vacuum ([`vacuum.mqtt`](https://www.home-assistant.io/integrations/vacuum.mqtt/))



### Capabilities <a id="capabilities" />

#### Basic control (`BasicControlCapability`)

*Node, capability: [BasicControlCapability](/pages/usage/capabilities-overview/#basiccontrolcapability)*

##### Operation (`operation`)

*Property, command, not retained*

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/BasicControlCapability/operation/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/BasicControlCapability/operation`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `START`, `STOP`, `PAUSE`, `HOME`)





#### Carpet Mode (`CarpetModeControlCapability`)

*Node, capability: [CarpetModeControlCapability](/pages/usage/capabilities-overview/#carpetmodecontrolcapability)*

**Note:** This is an optional exposed capability handle and thus will only be available via MQTT if enabled in the Valetudo configuration.

##### Carpet Mode (`enabled`)

*Property, readable, settable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/CarpetModeControlCapability/enabled`
- Set topic: `<TOPIC PREFIX>/<IDENTIFIER>/CarpetModeControlCapability/enabled/set`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `ON`, `OFF`)

Sample value:

```
OFF
```

Home Assistant components controlled by this property:

- Carpet Mode ([`switch.mqtt`](https://www.home-assistant.io/integrations/switch.mqtt/))





#### Consumables monitoring (`ConsumableMonitoringCapability`)

*Node, capability: [ConsumableMonitoringCapability](/pages/usage/capabilities-overview/#consumablemonitoringcapability)*

**Note:** This is an optional exposed capability handle and thus will only be available via MQTT if enabled in the Valetudo configuration.

{% alert "warning" %}Some information contained in this document may not be exactly what is sent or expected by actual robots, since different vendors have different implementations. Refer to the table below.

| What | Reason |
|------|--------|
| Properties | Consumables depend on the robot model. |
| Property datatype and units | Some robots send consumables as remaining time, others send them as endurance percent remaining. |
{% endalert %}

##### Consumable (minutes) (`<CONSUMABLE-MINUTES>`)

*Property, readable, retained*

This handle returns the consumable remaining endurance time as an int representing seconds remaining.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-MINUTES>`
- Data type: [integer](https://homieiot.github.io/specification/#integer)

Sample value:

```json
29520
```

Home Assistant components controlled by this property:

- Consumable (minutes) ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Reset the consumable (`<CONSUMABLE-MINUTES>/reset`)

*Property, command, not retained*

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-MINUTES>/reset/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-MINUTES>/reset`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `PERFORM`)

Home Assistant components controlled by this property:

- Reset &lt;CONSUMABLE-MINUTES&gt; Consumable ([`button.mqtt`](https://www.home-assistant.io/integrations/button.mqtt/))



##### Consumable (percent) (`<CONSUMABLE-PERCENT>`)

*Property, readable, retained*

This handle returns the consumable remaining endurance percentage.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-PERCENT>`
- Data type: [integer percentage](https://homieiot.github.io/specification/#percent) (range: 0 to 100, unit: %)

Sample value:

```json
59
```

Home Assistant components controlled by this property:

- Consumable (percent) ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Reset the consumable (`<CONSUMABLE-PERCENT>/reset`)

*Property, command, not retained*

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-PERCENT>/reset/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/ConsumableMonitoringCapability/<CONSUMABLE-PERCENT>/reset`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `PERFORM`)

Home Assistant components controlled by this property:

- Reset &lt;CONSUMABLE-PERCENT&gt; Consumable ([`button.mqtt`](https://www.home-assistant.io/integrations/button.mqtt/))





#### Current Statistics (`CurrentStatisticsCapability`)

*Node, capability: [CurrentStatisticsCapability](/pages/usage/capabilities-overview/#currentstatisticscapability)*

**Note:** This is an optional exposed capability handle and thus will only be available via MQTT if enabled in the Valetudo configuration.

{% alert "warning" %}Some information contained in this document may not be exactly what is sent or expected by actual robots, since different vendors have different implementations. Refer to the table below.

| What | Reason |
|------|--------|
| Properties | Available statistics depend on the robot model. |
{% endalert %}

##### Current Statistics Area (`area`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/CurrentStatisticsCapability/area`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: cm²)

Sample value:

```json
630000
```

Home Assistant components controlled by this property:

- Current Statistics Area ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Current Statistics Time (`time`)

*Property, readable, retained*

This handle returns the current statistics time in seconds

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/CurrentStatisticsCapability/time`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: s)

Sample value:

```json
1440
```

Home Assistant components controlled by this property:

- Current Statistics Time ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))





#### Fan control (`FanSpeedControlCapability`)

*Node, capability: [FanSpeedControlCapability](/pages/usage/capabilities-overview/#fanspeedcontrolcapability)*

Status attributes managed by this node:

- PresetSelectionStateAttribute

##### Fan (`preset`)

*Property, readable, settable, retained*

This handle allows setting the fan. It accepts the preset payloads specified in `$format` or in the HAss json attributes.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/FanSpeedControlCapability/preset`
- Set topic: `<TOPIC PREFIX>/<IDENTIFIER>/FanSpeedControlCapability/preset/set`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `off`, `min`, `low`, `medium`, `high`, `turbo`, `max`)

{% alert "warning" %}Some information contained in this document may not be exactly what is sent or expected by actual robots, since different vendors have different implementations. Refer to the table below.

| What | Reason |
|------|--------|
| Enum payloads | Different robot models have different fan presets. Always check `$format`/`json_attributes` during startup. |
{% endalert %}

Sample value:

```
max
```

Home Assistant components controlled by this property:

- Fan ([`select.mqtt`](https://www.home-assistant.io/integrations/select.mqtt/))





#### Go to location (`GoToLocationCapability`)

*Node, capability: [GoToLocationCapability](/pages/usage/capabilities-overview/#gotolocationcapability)*

##### Go to location (`go`)

*Property, command, not retained*

This handle accepts a JSON object identical to the one used by the REST API.

Simply use the Map in the Valetudo UI, place the GoTo marker and then long-press the button that would start the action.<br/>
This will open a modal containing the copy-pasteable payload.

Sample payload:

```json
{
  "coordinates": {
    "x": 50,
    "y": 50
  }
}
```

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/GoToLocationCapability/go/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/GoToLocationCapability/go`
- Data type: [string](https://homieiot.github.io/specification/#string) (format: `same json as the REST interface`)





#### Locate (`LocateCapability`)

*Node, capability: [LocateCapability](/pages/usage/capabilities-overview/#locatecapability)*

##### Locate (`locate`)

*Property, command, not retained*

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/LocateCapability/locate/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/LocateCapability/locate`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `PERFORM`)

Home Assistant components controlled by this property:

- Play locate sound ([`button.mqtt`](https://www.home-assistant.io/integrations/button.mqtt/))





#### Segment cleaning (`MapSegmentationCapability`)

*Node, capability: [MapSegmentationCapability](/pages/usage/capabilities-overview/#mapsegmentationcapability)*

##### Clean segments (`clean`)

*Property, command, not retained*

This handle accepts a JSON object identical to the one used by the REST API.

Simply use the Map in the Valetudo UI, select the desired segments and iterations and then long-press the button that would start the action.<br/>
This will open a modal containing the copy-pasteable payload.


**Note:** Not all firmwares support customOrder.

Sample payload:

```json
{
  "segment_ids": [
    "20",
    "18",
    "16"
  ],
  "iterations": 2,
  "customOrder": true
}
```

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/MapSegmentationCapability/clean/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/MapSegmentationCapability/clean`
- Data type: [string](https://homieiot.github.io/specification/#string) (format: `same json as the REST interface`)





#### Speaker volume control (`SpeakerVolumeControlCapability`)

*Node, capability: [SpeakerVolumeControlCapability](/pages/usage/capabilities-overview/#speakervolumecontrolcapability)*

**Note:** This is an optional exposed capability handle and thus will only be available via MQTT if enabled in the Valetudo configuration.

##### Speaker volume (`value`)

*Property, readable, settable, retained*

This handle returns the current speaker volume

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/SpeakerVolumeControlCapability/value`
- Set topic: `<TOPIC PREFIX>/<IDENTIFIER>/SpeakerVolumeControlCapability/value/set`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (range: 0 to 100)

Sample value:

```json
80
```

Home Assistant components controlled by this property:

- Speaker volume ([`number.mqtt`](https://www.home-assistant.io/integrations/number.mqtt/))





#### Total Statistics (`TotalStatisticsCapability`)

*Node, capability: [TotalStatisticsCapability](/pages/usage/capabilities-overview/#totalstatisticscapability)*

**Note:** This is an optional exposed capability handle and thus will only be available via MQTT if enabled in the Valetudo configuration.

{% alert "warning" %}Some information contained in this document may not be exactly what is sent or expected by actual robots, since different vendors have different implementations. Refer to the table below.

| What | Reason |
|------|--------|
| Properties | Available statistics depend on the robot model. |
{% endalert %}

##### Total Statistics Area (`area`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/TotalStatisticsCapability/area`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: cm²)

Sample value:

```json
3150000
```

Home Assistant components controlled by this property:

- Total Statistics Area ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Total Statistics Count (`count`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/TotalStatisticsCapability/count`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: #)

Sample value:

```json
5
```

Home Assistant components controlled by this property:

- Total Statistics Count ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Total Statistics Time (`time`)

*Property, readable, retained*

This handle returns the total statistics time in seconds

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/TotalStatisticsCapability/time`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: s)

Sample value:

```json
7200
```

Home Assistant components controlled by this property:

- Total Statistics Time ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))





#### Wi-Fi configuration (`WifiConfigurationCapability`)

*Node, capability: [WifiConfigurationCapability](/pages/usage/capabilities-overview/#wificonfigurationcapability)*

Home Assistant components controlled by this node:

- Wi-Fi configuration ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))

##### Frequency (`frequency`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/WifiConfigurationCapability/frequency`
- Data type: [string](https://homieiot.github.io/specification/#string)

Sample value:

```
2.4ghz
```



##### IP addresses (`ips`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/WifiConfigurationCapability/ips`
- Data type: [string](https://homieiot.github.io/specification/#string)

Sample value:

```
192.168.100.100,fe80::1ff:fe23:4567:890a,fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
```



##### Signal (`signal`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/WifiConfigurationCapability/signal`
- Data type: [integer](https://homieiot.github.io/specification/#integer) (unit: dBm)

Sample value:

```json
-72
```



##### Wireless network (`ssid`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/WifiConfigurationCapability/ssid`
- Data type: [string](https://homieiot.github.io/specification/#string)

Sample value:

```
Valetudo Wi-Fi
```





#### Zone cleaning (`ZoneCleaningCapability`)

*Node, capability: [ZoneCleaningCapability](/pages/usage/capabilities-overview/#zonecleaningcapability)*

##### Start zoned cleaning (`start`)

*Property, command, not retained*

This handle accepts a JSON object identical to the one used by the REST API.

Simply use the Map in the Valetudo UI, create the desired zones, select the desired iterations and then long-press the button that would start the action.<br/>
This will open a modal containing the copy-pasteable payload.

Sample payload:

```json
{
  "zones": [
    {
      "points": {
        "pA": {
          "x": 50,
          "y": 50
        },
        "pB": {
          "x": 100,
          "y": 50
        },
        "pC": {
          "x": 100,
          "y": 100
        },
        "pD": {
          "x": 50,
          "y": 100
        }
      }
    }
  ],
  "iterations": 1
}
```

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/ZoneCleaningCapability/start/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/ZoneCleaningCapability/start`
- Data type: [string](https://homieiot.github.io/specification/#string) (format: `same json as the REST interface`)





### Map data

*Node*

#### Raw map data (`map-data`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/MapData/map-data`
- Data type: [string](https://homieiot.github.io/specification/#string) (format: `json, but deflated`)



#### Raw map data for Home Assistant (`map-data-hass`)

*Property, readable, retained*

This handle is added automatically if Home Assistant autodiscovery is enabled. It provides a map embedded in a PNG image that recommends installing the Valetudo Lovelace card.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/MapData/map-data-hass`
- Data type: [string](https://homieiot.github.io/specification/#string)

Home Assistant components controlled by this property:

- Map data ([`camera.mqtt`](https://www.home-assistant.io/integrations/camera.mqtt/))



#### Map segments (`segments`)

*Property, readable, retained*

This property contains a JSON mapping of segment IDs to segment names.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/MapData/segments`
- Data type: [string](https://homieiot.github.io/specification/#string) (JSON)

Sample value:

```json
{
  "16": "Hallway",
  "18": "Bathroom",
  "20": "Kitchen"
}
```

Home Assistant components controlled by this property:

- Map segments ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))





### Valetudo Events

*Node*

#### Events (`valetudo_events`)

*Property, readable, retained*

This property contains all raised and not yet processed ValetudoEvents.

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/ValetudoEvents/valetudo_events`
- Data type: [string](https://homieiot.github.io/specification/#string) (JSON)

Sample value:

```json
{
  "23e60558-c286-4bb7-b499-b4e00c6b3bb6": {
    "__class": "ErrorStateValetudoEvent",
    "metaData": {},
    "id": "23e60558-c286-4bb7-b499-b4e00c6b3bb6",
    "timestamp": "2026-12-30T15:30:06.959Z",
    "processed": false,
    "message": "This is an error message"
  },
  "pending_map_change": {
    "__class": "PendingMapChangeValetudoEvent",
    "metaData": {},
    "id": "pending_map_change",
    "timestamp": "2026-12-30T15:30:06.958Z",
    "processed": false
  },
  "fcf6d7c8-2a54-4fef-9315-b5ae37b7eede": {
    "__class": "DustBinFullValetudoEvent",
    "metaData": {},
    "id": "fcf6d7c8-2a54-4fef-9315-b5ae37b7eede",
    "timestamp": "2026-12-30T15:30:06.958Z",
    "processed": false
  }
}
```

Home Assistant components controlled by this property:

- Events ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



#### Interact with Events (`valetudo_events/interact`)

*Property, command, not retained*

Note that the interaction payload is event-specific, but for most use-cases, the example should be sufficient.

Sample payload for a dismissible event (e.g. an ErrorStateValetudoEvent):

```json
{
  "id": "b89bd27c-5563-4cfd-87df-2f23e8bbeef7",
  "interaction": "ok"
}
```

- Command topic: `<TOPIC PREFIX>/<IDENTIFIER>/ValetudoEvents/valetudo_events/interact/set`
- Command response topic: `<TOPIC PREFIX>/<IDENTIFIER>/ValetudoEvents/valetudo_events/interact`
- Data type: [string](https://homieiot.github.io/specification/#string) (JSON)





### Status <a id="status" />

#### Battery state (`BatteryStateAttribute`)

*Node*

Status attributes managed by this node:

- BatteryStateAttribute

##### Battery level (`level`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/BatteryStateAttribute/level`
- Data type: [integer percentage](https://homieiot.github.io/specification/#percent) (unit: %)

Sample value:

```json
42
```

Home Assistant components controlled by this property:

- Battery level ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Battery status (`status`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/BatteryStateAttribute/status`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `none`, `charging`, `discharging`, `charged`)

Sample value:

```
charging
```





#### Vacuum status (`StatusStateAttribute`)

*Node*

Status attributes managed by this node:

- StatusStateAttribute

Home Assistant components controlled by this node:

- Error ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))

##### Robot Error (`error`)

*Property, readable, retained*

This property contains the current ValetudoRobotError (if any)

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/StatusStateAttribute/error`
- Data type: [string](https://homieiot.github.io/specification/#string) (JSON)

Sample value:

```json
{
  "severity": {
    "kind": "none",
    "level": "none"
  },
  "subsystem": "none",
  "message": ""
}
```



##### Error description (`error_description`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/StatusStateAttribute/error_description`
- Data type: [string](https://homieiot.github.io/specification/#string)

Sample value:

```
No error
```



##### Status flag (`flag`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/StatusStateAttribute/flag`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `none`, `zone`, `segment`, `spot`, `target`, `resumable`, `mapping`)

Sample value:

```
segment
```

Home Assistant components controlled by this property:

- Status Flag ([`sensor.mqtt`](https://www.home-assistant.io/integrations/sensor.mqtt/))



##### Status (`status`)

*Property, readable, retained*

- Read topic: `<TOPIC PREFIX>/<IDENTIFIER>/StatusStateAttribute/status`
- Data type: [enum](https://homieiot.github.io/specification/#enum) (allowed payloads: `error`, `docked`, `idle`, `returning`, `cleaning`, `paused`, `manual_control`, `moving`)

Sample value:

```
cleaning
```





