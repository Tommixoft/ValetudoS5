---
title: Roborock
category: Installation
order: 11
---
# Roborock rooting and installation

For most S5, the [OTA](#ota) method is all you need.

Note that all rooting guides assume a factory-new robot that has never been connected to the vendor cloud.<br/>
If you've used any vendor apps before, make sure to do a full factory-reset before starting with the rooting procedure.

<div class="section-box">

## OTA

The ***O**ver-**t**he-**A**ir[-Update]* rooting method is the easiest one requiring no disassembly nor attaching any cables.
However, since Xiaomi disabled local OTA in newer versions of the `miio_client` (> 3.3.9), you might need to downgrade your firmware by factory resetting your robot.

Unfortunately, robots made after 2020-03 come with a non-local-OTA capable recovery firmware version so for those robots
you will need to follow the instructions below.

This works by using the official OTA update mechanism to push a customized (rooted + valetudo) firmware image to the robot.
It will happily accept that, because they aren't signed. For more information, check out the talk
[Unleash your smart-home devices: Vacuum Cleaning Robot Hacking](https://media.ccc.de/v/34c3-9147-unleash_your_smart-home_devices_vacuum_cleaning_robot_hacking).



First, make sure to do a full factory reset before continuing with the guide or else the installation will likely fail.
See [https://github.com/dgiese/dustcloud/wiki/Xiaomi-Vacuum-Robots-Factory-Reset](https://github.com/dgiese/dustcloud/wiki/Xiaomi-Vacuum-Robots-Factory-Reset) for instructions on how to do that.

### Building the Firmware Image

To build the firmware, head over to the [Dustfab](https://fab.valetudo.cloud/) and request a rooted firmware image for your specific robot.
Make sure to select the `OTA update` output format option.

### Flashing the firmware image

To flash the rooted firmware `.pkg`, there's an all-in-one tool that just does the right thing:
[valetudo-helper-miioota](https://github.com/Hypfer/valetudo-helper-miioota).

Just download the binary from the releases section, connect your laptop to the robots Wi-Fi access point and use it to install the `.pkg`.
A successful run should look similar to this:

```
./valetudo-helper-miioota install-firmware v11_2034.pkg 
Starting installer.
If you experience issues, make sure to disable your firewall and/or VPN.
Also, make sure that the robot is docked during the firmware update procedure.
If the install still fails, try turning the robot off and back on again and/or moving the laptop closer to it.

Robot discovery started...
Scan done.
Successfully discovered robot at 192.168.8.1
Reading firmware image..
Successfully read firmware image. Size: 78.62 MiB MD5Sum: fe820a713ec9efdfa3990b5d776e2cda

Listing for firmware download requests on http://192.168.8.10:34505/firmware
Response from robot: [ 'ok' ]
Received firmware download request from ::ffff:192.168.8.1..

Download seems to have finished.
The robot should now install the firmware. It will take 5-10 minutes.
Exiting..
```

Please keep the distance between your WiFi antenna and your robot as short as possible or the connection might get lost.

After the successful transfer of the image to the robot, the robot will start flashing the image. This will take about 5~10 minutes.
After the process is done, the robot will state that the update was successful.

You can now return to the [getting started guide](/pages/general/getting-started/#joining_wifi).

#### Troubleshooting

* Firewall active? - Disable your personal firewall.
* Using a VM to flash the image? - Try to flash the image from your Host
* Your PC does not know how to route, is more than one network interfaces active? Maybe disable LAN?
* Are you sure that you're running an OTA-rootable firmware? If not, try doing a full factory reset
* Distance between WiFi devices is to big. Try putting the robo near your PC.
* Battery is lower than 20%. Please Charge. Place the Vacuum in the dock.

#### Updating

After you've installed your first rooted firmware image on the robot, subsequent firmware updates (if any) do no longer work via the OTA interface.
Instead, the Installer package format will be used.

Once you have it, throw the tar into `/mnt/data` on the robot, untar and run `install_a.sh/install_b.sh`.
The script will complain if it is not the right one for the currently booted partition, so just start with `_a`.

</div>
<div class="section-box">

## Vinda

{% alert "warning" %}
  <p>
    This rooting method predates me taking ownership of the whole stack and ensuring quality standards.<br/>
    I highly recommend choosing a different robot, but, if you must, consider this non-canon.
  </p>
{% endalert %}

The vinda file method unfortunately requires full disassembly of the robot as well as soldering some wires which will
void your warranty.

In short, there's a file called `vinda` which contains the root password XOR'd with `0x37`.
By dropping into the u-boot shell, you can use the `ext4load` u-boot command usually used for loading a kernel to load
that file into memory and therefore read out the root password.

Then, you simply use an interactive shell via UART to achieve persistence.

Dennis made two videos explaining both disassembly as well as the actual root procedure.
They can be found here: [https://www.youtube.com/playlist?list=PL9PoaNtZCJRZc61c792VCr_I6jQK_IdSb](https://www.youtube.com/playlist?list=PL9PoaNtZCJRZc61c792VCr_I6jQK_IdSb)

Don't be confused by the Video not mentioning your particular robot model.
It's the same procedure for the S5.

Also, your robot might come with a newer firmware, which doesn't feature a `vinda` file.
In that case, you'll need to follow the instructions below.

</div>
<div class="section-box">

## Init override

{% alert "warning" %}
  <p>
    This rooting method predates me taking ownership of the whole stack and ensuring quality standards.<br/>
    I highly recommend choosing a different robot, but, if you must, consider this non-canon.
  </p>
{% endalert %}

For robots/firmwares without a `vinda` file, the approach here is to drop into the u-boot shell and edit the
kernel commandline so that `init` becomes `/bin/sh` which also gives you a rootshell, but requires you to quickly do some
initializing, because otherwise the hardware watchdog will reboot the robot.

Furthermore, due to limited storage, the new firmware is actually streamed onto the device.

The disassembly process plus the testpoints used are the same as the vinda method above so make sure to watch those videos
before attempting this.

The procedure is documented here: [https://builder.dontvacuum.me/x6cheatsheet.txt](https://builder.dontvacuum.me/x6cheatsheet.txt)

</div>
