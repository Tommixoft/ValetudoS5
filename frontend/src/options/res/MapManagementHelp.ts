export const MapManagementHelp = `
## Map Management

This page allows you to do map-related tasks. What exactly can be done here depends on the firmware of your robot.

You need to enable persistent maps before you can do most map-related things.

A new map is only saved after a full cleanup task, including the robot returning to the dock on its own.

### Terminology

Please note that all these concepts need firmware support by your robot.
Not everything might be available on every robot. 

#### Segments

A segment is a partition of the map as decided by the robots' firmware.
Segments enable you to just clean one or more predefined areas. Most firmwares also allow naming them.

You may know them as rooms, however they don't necessarily have to be actual rooms.
There could for example be a segment, which is just the area around your dining table.

On most firmwares, the robot uses the segment data to optimize its navigation and drive the most efficient path.

#### Zones

Zones are just rectangles that you can draw on the map to send the robot there.
Depending on the firmware of your robot, it might accept just one or multiple zones as an input.
`;
