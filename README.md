<div align="center">
    <img src="https://github.com/Hypfer/Valetudo/blob/master/assets/logo/valetudo_logo_with_name.svg" width="800" alt="valetudo">
    <p align="center"><h2>Free your vacuum from the cloud</h2></p>
</div>

## About this build

This is an unofficial build of [Valetudo](https://github.com/Hypfer/Valetudo) for the **Roborock S5**.
Please don't report problems with it to the Valetudo project.

It adds:
- [Custom battery levels](#custom-battery-levels) for returning to the dock and for continuing the cleanup, also from [Home Assistant](#home-assistant)
- [Room settings](#room-settings): a different fan speed and number of cleanings for each room
- [Battery health](#battery-health): see how much the robot gets done with its battery and if it is wearing out
- [Uploading a new version](#update-you-already-have-this-build) on the Updater page. In return, it never checks GitHub for updates,
  as the official releases don't have these changes.

Except for uploading a new version, all of this **only works on the Roborock S5** (not the S5 Max). On all other robots, the settings don't appear and nothing changes.
Uploading a new version isn't tied to the S5, but the file has to be built for the processor of the robot.

### Custom battery levels

By itself, the S5 cleans until the battery is down to 20%, returns to the dock and continues at 80%. This can't be changed in the stock Valetudo.
With this build, you choose both levels. For example, with 40% and 70%, the robot returns to the dock at 40%, recharges to 70%
and then automatically continues with what is left of the cleanup.

You can find the settings in **Options → Robot → Quirks**:

<img src="assets/screenshots/recharge_levels.png" width="497" alt="The dock level and resume level settings">

| Setting | Values | What it does |
|---|---|---|
| Recharge during cleanup: Dock level | off, 25% to 90% | The robot returns to the dock when the battery drops to this level. "off" is the default and leaves everything to the robot |
| Recharge during cleanup: Resume level | 35% to 100% | The robot continues the cleanup at this level. It has to be at least 10% above the dock level |

Good to know:
- It works for full, room and zone cleanups, no matter if they were started by you, a timer or Home Assistant.
- Full cleanups need a map with rooms, which requires firmware 2008 or newer. Without rooms, the robot cleans until 20% as usual.
- If the robot itself forgets the interrupted cleanup, Valetudo starts the rooms or zones that weren't finished yet.
  The room it was in when it left is then cleaned again from the start.
- It doesn't continue during the do not disturb time, but waits for the end of it. This also works if the robot reboots at night.
- If you stop, pause or send the robot to the dock yourself, it stays there and doesn't continue on its own.
- A cleanup that you start with less battery than the dock level isn't interrupted until the battery is at 20%.
- If recharging doesn't help to finish at least one more room or zone, or after five recharges, the robot continues until 20%.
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
| Continue cleanup | The same as "Continue now" |

### Room settings

You can find them in **Options → Map → Room Settings**:

<img src="assets/screenshots/room_settings.png" width="640" alt="The fan speed and number of cleanings of each room">

- **Fan speed:** It changes automatically when the robot starts to clean another room. Afterwards, the previous one is selected again.
- **Cleanings:** Rooms with more than one are cleaned again after the robot has finished everything else and returned to the dock.
  This doesn't happen if you stop the cleanup or send the robot to the dock yourself.
- It works for full cleanups and selected rooms, but not for zones.
- If you reset the map, the room settings are deleted.

### Battery health

You can find it in **Robot → Battery** in the menu:

<img src="assets/screenshots/battery_health.png" width="640" alt="The area and time per 10% battery over time">

Every time the robot has used at least 10% of its battery during a cleanup, it notes how long it cleaned and how much area it covered.
After six cleanups with the same fan speed, it also shows how much that changed since the first ones.
If you replace the battery, press **Battery replaced** to start over.

### Has this been tested?

So far, only with a simulated robot. The Valetudo log shows what it does and why.
The screenshots show example data.

### Which file do I need?

| File | Size | Use it |
|---|---|---|
| `build/armv7/valetudo.upx` | about 14 MB | by default. It is compressed and fits on robots with little free space |
| `build/armv7/valetudo` | about 34 MB | if the compressed one doesn't work for you |

See [Building it yourself](#building-it-yourself) if you don't have these files.

### Install: you have the stock Valetudo

The stock Valetudo can't install this build by itself, so the first installation needs SSH access to the robot.
Your settings, map and timers are kept.

Run these commands on your computer, in the folder that contains `valetudo.upx`. Replace `ROBOT_IP` with the IP address of your robot.
If SSH refuses to connect because of the host key type, add `-o HostKeyAlgorithms=+ssh-rsa` to the `ssh` and `scp` commands.

1. Dock the robot and find out where Valetudo is installed:
   ```sh
   ssh root@ROBOT_IP "ls -l /proc/*/exe 2>/dev/null | grep valetudo"
   ```
   The path is shown after the `->`. On the S5, it usually is `/usr/local/bin/valetudo`. If yours is different, use it in all of the following commands.
2. Save a backup of your current version:
   ```sh
   scp -O root@ROBOT_IP:/usr/local/bin/valetudo valetudo-backup
   ```
3. Copy the new version to the robot:
   ```sh
   scp -O valetudo.upx root@ROBOT_IP:/mnt/data/valetudo-new
   ```
4. Install it and reboot:
   ```sh
   ssh root@ROBOT_IP "cp /mnt/data/valetudo-new /usr/local/bin/valetudo.new && chmod +x /usr/local/bin/valetudo.new && mv /usr/local/bin/valetudo.new /usr/local/bin/valetudo && rm /mnt/data/valetudo-new && reboot"
   ```
5. Wait a few minutes, open the web interface and reload the page with Ctrl + F5.
   It worked if the Updater page has an "Upload Binary" button.

To go back to the stock Valetudo, repeat steps 3 and 4 with `valetudo-backup` instead of `valetudo.upx`.

### Update: you already have this build

You don't need SSH for this.

1. Dock the robot.
2. Open **Updater** in the menu and press **Upload Binary**.

   <img src="assets/screenshots/updater_upload.png" width="640" alt="The Updater page with the Upload Binary button">
3. Select the new `valetudo.upx` and wait for the upload to finish.
4. Press **Apply Update** and confirm within 10 minutes. After that, the uploaded file is discarded.
5. Wait until Valetudo has restarted. If the page doesn't come back by itself, reload it. If that doesn't help, reboot the robot.

The updater only checks if the file is a program for the processor of the robot. If you install something that isn't a working Valetudo,
you will need SSH to restore it, as described above.

> [!WARNING]
> Everyone who can open the web interface can upload and install a file. If you don't trust every device in your network,
> set a password in **Options → Connectivity → Auth Settings**.

### Building it yourself

This requires [Node.js](https://nodejs.org/) 20 or newer and Git.

```sh
npm ci
npm run build_openapi_schema
npm run build --workspace=frontend
npm run build_armv7 --workspace=backend
```

This creates `build/armv7/valetudo`. For the compressed `valetudo.upx`, run `npm run build` followed by `npm run upx`,
which builds and compresses the files for all supported processors.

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
