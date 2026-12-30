---
title: Supported Robots
category: General
order: 10
---

# Supported Robots

ValetudoS5 only supports the Roborock S5. It doesn't start on any other robot, not even on the S5 Max.<br/>
For everything else, use the original [Valetudo](https://valetudo.cloud/pages/general/supported-robots/).

If you're interested in hardware specifics, teardowns and more, check out Dennis Giese's [Vacuum Robot Overview](https://robotinfo.dev/).

## Roborock S5

<img src="../img/robots/roborock/roborock_s5.jpg" width="1300" height="341"/>

The Roborock S5 is sold as:
- Roborock S5
- Xiaomi Mi Roborock S502-00

### Comments

Rooting is pretty easy, only requiring a Laptop. All warranty seals stay intact.

Note that segment support is only available starting with firmware version 2008 so make sure you're up-to-date.

Depending on your OpenSSH version, it might be necessary to add `-o HostKeyAlgorithms=+ssh-rsa` when trying to ssh into the rooted robot.

### Details

**Valetudo Binary**: `armv7`

### Rooting instructions

- [OTA](/pages/installation/roborock/#ota)
