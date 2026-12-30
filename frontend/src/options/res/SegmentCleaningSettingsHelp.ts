export const SegmentCleaningSettingsHelp = `
## Room Settings

Here, you can choose how each room (segment) is cleaned.

### Fan speed

The fan speed changes automatically when the robot starts to clean another room.
"Default" uses the fan speed that was selected when the cleanup started. After the cleanup, it is selected again.

If you select a different fan speed during a cleanup, it is used for all rooms without their own setting.

### Cleanings

Rooms that should be cleaned more than once are cleaned again at the end, after the robot has finished everything else and returned to the dock.
This doesn't happen if you stop the cleanup or send the robot to the dock yourself.

### Good to know

- This works for full cleanups and when cleaning selected rooms, no matter how they were started. Zones aren't affected.
- If you select more than one iteration on the map, it counts towards the number of cleanings.
- If you reset the map, all room settings are deleted. After splitting or joining rooms, check if the settings still belong to the right ones.
`;
