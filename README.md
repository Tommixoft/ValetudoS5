<div align="center">
    <img src="https://github.com/Hypfer/Valetudo/blob/master/assets/logo/valetudo_logo_with_name.svg" width="800" alt="valetudo">
    <p align="center"><h2>Free your vacuum from the cloud</h2></p>
</div>

## About ValetudoS5

This is an unofficial fork of [Valetudo](https://github.com/Hypfer/Valetudo) for the **Roborock S5**.
Please don't report problems with it to the Valetudo project.

It adds:
- [Custom battery levels](#custom-battery-levels) for returning to the dock and for continuing the cleanup, also from [Home Assistant](#home-assistant).
  Continuing exactly where the robot stopped **requires firmware 2034**
- [Room settings](#room-settings): a different fan speed and number of cleanings for each room
- [Saved maps](#saved-maps): save the map under a name and restore it with a button or automatically at a set time
- [Battery health](#battery-health): see how much the robot gets done with its battery and if it is wearing out
- [Updates](#update-you-already-have-valetudos5) from the [releases of this fork](https://github.com/Tommixoft/ValetudoS5/releases) or by uploading a file. The official releases are never installed,
  as they don't have these changes.

ValetudoS5 **only works on the Roborock S5** (not the S5 Max). Everything that is only needed for other robots has been removed, so it doesn't start on them.
The version number shows what you are using: `2026.12.0-s5.3` is the third release of ValetudoS5 that is based on Valetudo 2026.12.0.

### Custom battery levels

By itself, the S5 cleans until the battery is down to 20%, returns to the dock and continues at 80%. This can't be changed in the stock Valetudo.
With ValetudoS5, you choose both levels. For example, with 40% and 70%, the robot returns to the dock at 40%, recharges to 70%
and then automatically continues exactly where it stopped, even in the middle of a room.

> [!IMPORTANT]
> **This requires the robot firmware 3.5.8_002034, or 2034 for short.** It is part of the rooted image that
> you installed on the robot, and also the one in the example of the [installation guide of Valetudo](https://valetudo.cloud/pages/installation/roborock/#ota).
>
> To check, open **System Information** in the menu. The firmware version has to be `002034`. This is not the version of Valetudo.
> With any other version, the robot cleans the room it was in from the start again, and full cleanups need a map with rooms (firmware 2008 or newer).

You can find the settings in **Options → Robot → Quirks**:

<img src="assets/screenshots/recharge_levels.png" width="497" alt="The dock level and resume level settings">

| Setting | Values | What it does |
|---|---|---|
| Recharge during cleanup: Dock level | off, 25% to 90% | The robot returns to the dock when the battery drops to this level. "off" is the default and leaves everything to the robot |
| Recharge during cleanup: Resume level | 35% to 100% | The robot continues the cleanup at this level. It has to be at least 10% above the dock level |

Good to know:
- It works for full, room and zone cleanups, no matter if they were started by you, a timer or Home Assistant.
- It doesn't continue during the do not disturb time, but waits for the end of it. This also works if the robot reboots at night,
  but then it cleans the room it was in from the start again.
- If you stop, pause or send the robot to the dock yourself, it stays there and doesn't continue on its own.
- A cleanup that you start with less battery than the dock level isn't interrupted until the battery is at 20%.
- After five recharges during the same cleanup, the robot continues until 20%.
  If this happens often, increase the distance between the two levels.

#### Continue now

While the robot recharges, the home page shows when the cleanup continues:

<img src="assets/screenshots/recharge_status.png" width="300" alt="The recharge status with the Continue now and Stay docked buttons">

- **Continue now** (or the start button) continues right away, even during the do not disturb time.
- **Stay docked** cancels the rest of the cleanup.

#### Home Assistant

If MQTT is set up, these appear in Home Assistant automatically:

| Entity | What it does |
|---|---|
| Recharge dock level, Recharge resume level | Change the levels, e.g. `40%` or `off` |
| Recharge status | `none`, `returning`, `recharging` or `waiting` (for the end of the do not disturb time) |

The start button of the vacuum entity does the same as "Continue now" while the robot recharges, and it also continues a paused cleanup.

### Room settings

You can find them in **Options → Map → Room Settings**:

<img src="assets/screenshots/room_settings.png" width="640" alt="The fan speed and number of cleanings of each room">

- **Fan speed:** It changes automatically when the robot starts to clean another room. Afterwards, the previous one is selected again.
- **Cleanings:** Rooms with more than one are cleaned again after the robot has finished everything else and returned to the dock.
  This doesn't happen if you stop the cleanup or send the robot to the dock yourself.
- It works for full cleanups and selected rooms, but not for zones.
- If you reset the map, the room settings are deleted.

### Saved maps

If a door is closed during a cleanup, the robot might remember it as a wall and then refuse to clean the room behind it, even with the door open.
With saved maps, you save the map while everything on it is right and restore it whenever you need it.

You can find them in **Options → Map → Saved Maps**:

<img src="assets/screenshots/saved_maps.png" width="640" alt="The saved maps with the buttons to restore, rename and delete them">

- **Save current map:** You can save up to 5 maps and give each one a name. A saved map includes the rooms and their names as well as all **virtual walls and no-go zones**. It takes up less than 1 MB.
- **Restore:** The saved map replaces the current one, and the virtual walls and no-go zones are restored with it, exactly as they were when you saved the map.
  The ones that you added or changed since then are lost. If you still need the current map, save it first.
- Both only work if the robot has been in the dock for at least a minute and has finished its cleanup. After a restart of the robot or Valetudo, wait two minutes.
- Room settings and timers aren't part of a saved map. If you have split or joined rooms since you saved it, check if they still belong to the right rooms.
- Restoring a map replaces the first of the three snapshots that the firmware creates by itself.
  If you already use a script that restores a map in the same way, disable it so that they don't get in each other's way.

#### Restore a map automatically

Open **Timers** in the menu or with the button below the saved maps. Then add a timer with the action **Restore saved map**,
for example to start every day with the good map:

<img src="assets/screenshots/saved_maps_timer.png" width="418" alt="A timer that restores a saved map every night">

Choose a time at which the robot is usually in the dock. If it isn't, or if it hasn't finished its cleanup, nothing is restored until the next scheduled time.
If you also use a timer for a cleanup, restore the map at least a few minutes earlier. Many robots restart once every night, so don't choose exactly that time.

### Battery health

You can find it in **Robot → Battery** in the menu:

<img src="assets/screenshots/battery_health.png" width="640" alt="The area and time per 10% battery over time">

Every time the robot has used at least 10% of its battery during a cleanup, it notes how long it cleaned and how much area it covered.
After six cleanups with the same fan speed, it also shows how much that changed since the first ones.
If you replace the battery, press **Battery replaced** to start over.

### Has this been tested?

That the robot returns early and continues in the middle of a room was confirmed on a real S5 with firmware 2034, using a script that changes the level in the same way.
Restoring a map was also done on a real S5 with a script that uses the same files and the same command.
Everything else was only tested with a simulated robot. The Valetudo log shows what it does and why.
The screenshots show example data.

### Which file do I need?

Download one of these from the [latest release](https://github.com/Tommixoft/ValetudoS5/releases/latest):

| File | Size | Use it |
|---|---|---|
| `valetudo-armv7` | about 33 MB | if the robot has at least 40 MB of free space |
| `valetudo-armv7.upx` | about 13 MB | if it has less. It is the same, but compressed |

Step 1 of the installation shows how much space is free. In the following, `valetudo-armv7` is used.

### Install: you have the original Roborock or Xiaomi firmware

First, the robot needs a rooted firmware, which already contains the stock Valetudo. For the S5, this usually only takes a laptop with Wi-Fi, and you don't have to open the robot.
Robots made after March 2020 might need a different method. The guide below explains this.

1. Read the notes about the [Roborock S5](https://valetudo.cloud/pages/general/supported-robots/#roborock-s5) in the list of supported robots.
2. Follow the **[OTA installation guide](https://valetudo.cloud/pages/installation/roborock/#ota)** of Valetudo. It uses:
   - [Dustfab](https://fab.valetudo.cloud/) to get a rooted firmware image for your robot. Select the `OTA update` output format.
   - [valetudo-helper-miioota](https://github.com/Hypfer/valetudo-helper-miioota) to install that image on the robot
   - a [factory reset](https://github.com/dgiese/dustcloud/wiki/Xiaomi-Vacuum-Robots-Factory-Reset) before you start, as the installation will likely fail without it
3. Connect the robot to your Wi-Fi as described in the [getting started guide](https://valetudo.cloud/pages/general/getting-started/#joining-wifi).
4. Check the firmware version in **System Information**. If it isn't `002034`, you can still go on, but the robot can't [continue in the middle of a room](#custom-battery-levels).
5. You now have the stock Valetudo. Continue with the next section to replace it with ValetudoS5.

These guides and tools are not part of ValetudoS5. Rooting is at your own risk, and the robot no longer works with the Xiaomi or Roborock app afterwards.

### Install: you have the stock Valetudo

The stock Valetudo can't install ValetudoS5 by itself, so the first installation needs SSH access to the robot.
Your settings, map and timers are kept.

Run these commands on your computer, in the folder that contains `valetudo-armv7`. Replace `ROBOT_IP` with the IP address of your robot.
If SSH refuses to connect because of the host key type, add `-o HostKeyAlgorithms=+ssh-rsa` to the `ssh` and `scp` commands.

1. Dock the robot and find out where Valetudo is installed and how much space is free there:
   ```sh
   ssh root@ROBOT_IP "ls -l /proc/*/exe 2>/dev/null | grep valetudo; df -h /usr/local/bin"
   ```
   The path is shown after the `->`. On the S5, it usually is `/usr/local/bin/valetudo`. If yours is different, use it in all of the following commands.
2. Save a backup of your current version:
   ```sh
   scp -O root@ROBOT_IP:/usr/local/bin/valetudo valetudo-backup
   ```
3. Copy the new version to the robot:
   ```sh
   scp -O valetudo-armv7 root@ROBOT_IP:/mnt/data/valetudo-new
   ```
4. Install it and reboot:
   ```sh
   ssh root@ROBOT_IP "cp /mnt/data/valetudo-new /usr/local/bin/valetudo.new && chmod +x /usr/local/bin/valetudo.new && mv /usr/local/bin/valetudo.new /usr/local/bin/valetudo && rm /mnt/data/valetudo-new && sync && /sbin/reboot"
   ```
5. Wait a few minutes, open the web interface and reload the page with Ctrl + F5.
   It worked if the Updater page says that you are running ValetudoS5.

To go back to the stock Valetudo, repeat steps 3 and 4 with `valetudo-backup` instead of `valetudo-armv7`.

### Update: you already have ValetudoS5

You don't need SSH for this. Dock the robot and open **Updater** in the menu.

**From GitHub:**
1. Press **Check for Updates**. If there is a new version, it shows what changed.
2. Press **Download Update** and wait for it to finish.
3. Press **Apply Update** and confirm within 10 minutes.

ValetudoS5 never searches for updates by itself, only when you press the button.

**With a file from your computer**, e.g. because the robot has no internet access:
1. Press **Upload Binary** and select the file.
2. Press **Apply Update** and confirm within 10 minutes.

<img src="assets/screenshots/updater.png" width="640" alt="The Updater page with the buttons to upload a file and to check for updates">

Afterwards, wait until Valetudo has restarted. If the page doesn't come back by itself, reload it. If that doesn't help, reboot the robot.

If your version doesn't have the **Check for Updates** button yet, upload the file of the latest release once.

When uploading, the updater only checks if the file is a program for the processor of the robot. If you install something that isn't a working Valetudo,
you will need SSH to restore it, as described above.

> [!WARNING]
> Everyone who can open the web interface can upload and install a file. If you don't trust every device in your network,
> set a password in **Options → Connectivity → Auth Settings**.

### Releases

GitHub builds and publishes a new release by itself whenever something other than the documentation changes on the `master` branch.
It is only published if all checks and tests pass. See [release.yml](.github/workflows/release.yml).

One of them starts the finished file on a simulated S5 and lets it update itself, from GitHub as well as with a file, including a power loss afterwards.
This way, a version that doesn't start or can't be updated is never published.

### Building it yourself

This requires [Node.js](https://nodejs.org/) 22 and Git.

```sh
npm ci
npm run build_openapi_schema
npm run build --workspace=frontend
npm run build_armv7 --workspace=backend
npm run upx
```

This creates `build/armv7/valetudo` and the compressed `build/armv7/valetudo.upx`. Their version ends with `-s5.dev`.

To test if they start and can update themselves, which requires [Docker](https://www.docker.com/) and takes about three minutes:

```sh
npm run build_release_manifest
npm run test_updater
```

## About Valetudo

Valetudo is a cloud replacement for vacuum robots enabling local-only operation. It is not a custom firmware.<br/>
Here's a diagram illustrating the core operation principle:

[<img src="https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png" height=450>](https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png)

You can think of it as a (quoting a user) "brain parasite" for the vendor firmware.

This comes with pro's and con's, with the main pro being that we get to benefit from the hundreds of thousands of hours of
R&D the vendors put into their firmwares, but without the cloud and account requirements.

As such, it protects your data through not sharing it with anyone by being fully local, saves you from in-app ads, upselling, sudden subscriptions
and all the other fun enshittification tactics and playbooks.

Valetudo aims to be a generic abstraction, providing a responsive webinterface that allows control of the robot.
It can be used on phones, tablets as well as your desktop computer.

To integrate with other systems, it provides a REST-interface with inbuilt Swagger UI as documentation.
Additionally, it integrates with Home Assistant and other smarthome systems using MQTT.

Being a generic abstraction, Valetudo won't be a "feature-complete" reimplementation of the vendor apps, as that would also
mean inheriting all of their technical debt.
It does however support everything you need to have a proper, modern, cloud-free robot vacuum.

While being published under the Apache-2.0 license and clearly being FOSS, the governance and development model Valetudo operates under
is to be understood as that of "Freeware with source available". It is evidently much more than that when it comes to the freedoms provided by true FOSS,
but it is not the FOSS that only knows "community-driven" you might be used to from corporate co-option and come to expect when you read "FOSS".

For more information, check out the [newcomer guide](https://valetudo.cloud/pages/general/newcomer-guide/),
the [getting started guide](https://valetudo.cloud/pages/general/getting-started/) 
and also the docs in general at [https://valetudo.cloud](https://valetudo.cloud)

There, you will find a list of [supported robots](https://valetudo.cloud/pages/general/supported-robots/).

If you're looking for something less opinionated that also achieves "cloud-free modern vacuum robot connected to home assistant", check out [Roborock Local Server](https://github.com/Python-roborock/local_roborock_server) by [Luke Lashley](https://github.com/Lash-L).

## Screenshots

### Phone/Mobile
<img width="360" src="https://github.com/user-attachments/assets/21b6cb92-43e8-4c49-b7f4-e15bedaab094" /> <img width="360" src="https://github.com/user-attachments/assets/e4b32931-1116-4d19-bece-e48746a89664" />

<img width="360" src="https://github.com/user-attachments/assets/4fdad83d-3df1-4d24-929b-004ce6b3bff0" /> <img width="360" src="https://github.com/user-attachments/assets/422d54c8-6546-4616-9cd6-c1239be78c32" />

### Tablet/Desktop

<img width="1024" src="https://github.com/user-attachments/assets/28e7dea0-db0a-482b-92ba-8e9774b2416f" />

<img width="1024" src="https://github.com/user-attachments/assets/f9217069-ee10-42f4-8897-0c90703201b7" />

<img width="1024" src="https://github.com/user-attachments/assets/d7281e75-32c7-4a1e-a10b-95aef3b06a78" />
