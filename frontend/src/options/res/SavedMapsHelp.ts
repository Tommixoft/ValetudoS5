export const SavedMapsHelp = `
## Saved Maps

If a door is closed during a cleanup, the robot might remember it as a wall. Afterwards, it refuses to clean the room behind it, even with the door open.
To avoid that, save the map while everything on it is right and restore it whenever you need it.

A saved map includes the rooms and their names as well as all virtual walls and no-go zones.

### Save

The robot has to be in the dock for at least a minute, as it only saves its own map after a cleanup.
After the robot or Valetudo was restarted, this takes up to two minutes.

### Restore

The saved map replaces the current one, including its virtual walls and no-go zones. If you still need the current one, save it first.

To restore a map automatically, add a timer with the action "Restore saved map".
If the robot isn't in the dock or hasn't finished its cleanup at that time, nothing is restored until the next scheduled time.
If you also use a timer for a cleanup, restore the map at least a few minutes earlier. Don't choose a time at which the robot restarts.

### Good to know

- Room settings and timers aren't part of a saved map. If you have split or joined rooms since you saved it, check if they still belong to the right rooms.
- Restoring a map replaces one of the three snapshots that the robot creates by itself.
- Resetting the map or the configuration doesn't delete the saved maps.
`;
