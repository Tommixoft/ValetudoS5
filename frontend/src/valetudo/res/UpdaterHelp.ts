export const UpdaterHelp = `
## Updater

The Valetudo updater is a convenience feature aiming to make life with Valetudo a bit easier.

As it is built with privacy in mind, you will have to manually click a button to make it search for newer versions.
It uses the releases of [ValetudoS5](https://github.com/Tommixoft/ValetudoS5/releases), because the official ones do not contain its changes.

You can also upload a Valetudo binary for the architecture of your robot. Afterwards, use "Apply Update" to install it.
The robot has to be docked. If it isn't applied within 10 minutes, the binary will be discarded.

**Note: The updater can only check if the uploaded file is a program for the architecture of your robot. If it isn't a working
Valetudo binary, you will need SSH access to restore it.**

As the updater is just a convenience feature, there might be situations in which it doesn't work. In those situations,
you will have to do a manual update, which usually involves SSH access to the robot.

Sometimes, a configuration change might enable you to use the updater. In other instances, your model of robot might not
be able to use the updater at all as there's not enough storage built in. This is not a bug. That's just how it is.

It is also worth noting that the updater won't update the robots firmware. It only updates the Valetudo binary.

`;
