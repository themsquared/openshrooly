---
title: Choosing a CO2 sensor for a mushroom chamber
h1: How to choose a CO2 sensor for a mushroom chamber
description: Which CO2 sensor to put in a mushroom chamber. Why true infrared or photoacoustic parts beat guessed values, datasheet accuracy, placement and calibration.
date: 2026-12-11
updated: 2026-12-11
category: Chamber builds
answer: Pick a sensor that measures CO2 directly, with a non-dispersive infrared (NDIR) or photoacoustic NDIR element, not one that guesses CO2 from other gases. Growers aim for CO2 under about 800 ppm while mushrooms fruit, with oysters stalling above about 1,200 ppm, so you need a part that is good from 400 to 2,000 ppm. The Sensirion SCD40 and SCD41 are specified to plus or minus 50 ppm plus 5% or 2.5% of the reading in that range, which is about 70 to 90 ppm at 800 ppm. Mount it in the exhaust path, away from the mist, give it a steady supply, and calibrate it against outdoor air by hand because a sealed box never sees fresh air on its own.
species: pearl-oyster, king-oyster
related:
  - Fresh air calculator | /tools/fresh-air-planner
  - Humidity and fresh air | /guides/humidity-and-fresh-air
  - What Shroom Labs is and how it works | /docs
  - Build a chamber with an ESP32 and ESPHome | /blog/esp32-esphome-mushroom-fruiting-chamber
  - Pearl oyster grow profile | /profiles/pearl-oyster
  - King oyster grow profile | /profiles/king-oyster
---

## Why measure CO2 at all

Mushrooms breathe in oxygen and breathe out CO2, the same as you. In a closed box the CO2 climbs until you let fresh air in. Too much of it changes the shape of the mushroom. Oysters grow long stems and small caps. A fan on a timer is a good guess at the right amount of air, and our [fresh air calculator](/tools/fresh-air-planner) will size one. A sensor tells you whether the guess is right for your box, your block and your room.

The [humidity and fresh air guide](/guides/humidity-and-fresh-air) explains the trade off between air and moisture. This post is only about the sensor: which kind to buy, what the numbers on the datasheet mean, where to put it and how to keep it honest.

## What CO2 numbers you are aiming for

Different growers give slightly different targets. They agree on the direction.

- UC ANR runs 4 fresh air changes an hour at oyster pinning and keeps CO2 under 600 ppm.
- Penn State brings in enough fresh air at pinning to drop CO2 below 700 ppm.
- The SARE funded oyster booklet aims for under 800 ppm and says fruiting can stall above 1,200 ppm.
- A 2007 king oyster trial found that ventilation holding about 800 ppm beat a system at about 1,400 ppm for stem length, cap size, yield and quality.

Outdoor air is a little over 400 ppm, so the whole useful range sits between about 400 and 1,500 ppm. That is what the sensor has to read well. Our [pearl oyster](/profiles/pearl-oyster) and [king oyster](/profiles/king-oyster) profiles set their fan schedules to stay inside it, and each one lists its sources.

## Three kinds of sensor, and only two are real

**Photoacoustic NDIR.** The sensor shines infrared light that CO2 absorbs. The CO2 warms up and makes tiny pressure pulses, and a microphone reads them. Sensirion uses this in the SCD40 and SCD41, and the sensor itself is about 10 mm square. It counts as true CO2 measurement.

**NDIR.** The sensor shines infrared light through a small chamber of air and measures how much comes out the other side. CO2 absorbs a known wavelength, so less light means more CO2. The Senseair S8 and the Winsen MH-Z19B work this way. Also real CO2 measurement.

**Equivalent CO2 (eCO2) from a gas sensor.** Parts like the SGP30 do not detect CO2 at all. The SGP30 datasheet says its CO2 equivalent number is calculated from ethanol and hydrogen signals. A box full of mushrooms and damp substrate does not give off the gases that the calculation assumes people give off, so the reading can be wrong in any direction. Skip these for a chamber. They are fine for trends in a living room and not for a number you are going to act on.

## Compare the datasheet numbers

Accuracy is written as plus or minus a fixed number of ppm plus a percentage of the reading. At 800 ppm you add the two parts. The last column is that sum, worked out from the datasheet formula.

| Sensor | Technology | Accuracy | At 800 ppm | Response | Humidity limit |
| --- | --- | --- | --- | --- | --- |
| Sensirion SCD40 | Photoacoustic NDIR | 50 ppm + 5% of reading, 400 to 2,000 ppm | 90 ppm | 60 s typical | 0 to 95% RH, no condensation |
| Sensirion SCD41 | Photoacoustic NDIR | 50 ppm + 2.5% of reading to 1,000 ppm, then 50 ppm + 3% to 2,000 ppm | 70 ppm | 60 s typical | 0 to 95% RH, no condensation |
| Senseair S8 LP | NDIR | 40 ppm + 3% of reading, 400 to 2,000 ppm | 64 ppm | 2 minutes to 90% | 0 to 85% RH, no condensation |
| Winsen MH-Z19B | NDIR | 50 ppm + 5% of reading | 90 ppm | under 120 s to 90% | 0 to 95% RH, no condensation |

A few notes on the table.

- Every one of these is accurate enough. The gap between 64 and 90 ppm will not change what you do with the fan. Your decision is at 800 and 1,200 ppm, so you need a part that is roughly right and does not wander.
- The SCD41 has a wider specified range, up to 5,000 ppm, and the SCD40 stops at 2,000 ppm. Neither limit matters in a chamber that is working. It matters if a fan dies and you want to see how bad it got.
- The MH-Z19B is listed as discontinued by its maker. It is still on a lot of cheap boards, so check what you are buying.
- Response time is how long a reading takes to catch up with a step change. A minute or two is fine, because CO2 in a box moves slowly. It does mean you should not trigger a fan off a single reading. Use an average of a few.
- Sensirion warns that rough handling and soldering can shift the SCD4x reading until it is recalibrated, and says accuracy is restored by calibration at least 5 days after assembly.

For an ESP32 build I pick the SCD40 or SCD41 first. It talks I2C on the same two wires as your humidity sensor, it runs from 3.3 V and ESPHome has a ready made driver. The [ESP32 and ESPHome chamber post](/blog/esp32-esphome-mushroom-fruiting-chamber) has the wiring and a full example.

## Where to put it

**In the air that leaves the box.** Put the sensor near the exhaust, or at the height of the mushrooms, so it reads what the mushrooms breathe. Do not put it by the intake, where it only reads room air.

**Out of the mist.** The datasheet ratings for all four parts are non condensing. A sensor sitting in fog or in a spray of drops is outside what the maker tested. Mount it on a wall of the box with a small gap of air around it, away from the humidifier outlet and the fan blast.

**Away from heat.** The SCD4x datasheet says self heating and nearby parts change its temperature and humidity readings. Keep it off the light strip, the power supply and the fan motor.

**On its own clean power.** Sensirion says the SCD4x supply must stay within 30 mV of constant and recommends a separate low dropout regulator. Do not run it from the rail that also feeds the fogger.

**One sensor is enough.** If you want a second point, put it in the room, so you can tell a box problem from a room problem.

## Calibrate it by hand

Most of these sensors fix their own drift with automatic calibration. The idea is that the sensor sees fresh air, about 400 ppm, at least once a week and nudges its baseline to match. Sensirion says the SCD4x needs about 3 minutes of fresh air once a week for this to work, and that exposure to a level below the 400 ppm baseline can hurt accuracy while it is on.

A sealed chamber never sees fresh air on a schedule. It may sit well above outdoor levels all week, and the sensor can quietly treat that as its new floor. That is why the example in our ESPHome post turns automatic calibration off.

Then do the forced recalibration yourself every few months.

1. Take the powered, running sensor outdoors, out of the sun, and do not breathe on it.
2. Let it run at least 3 minutes. Sensirion asks for at least 3 minutes in a steady, uniform CO2 level before the command.
3. Send the forced recalibration command with the outdoor CO2 number. In ESPHome that is the calibrate action on the SCD4x.
4. Put it back in the box and wait a few minutes for the reading to settle.

Use a real outdoor number, not 400. NOAA publishes the global monthly mean CO2, which is a good reference for a rural or suburban yard. A parking lot or a street is not.

If you live at altitude or watch the weather, look at pressure too. Air pressure changes how many CO2 molecules sit in the sensor, so the reading shifts with it. Senseair gives its S8 a dependence of 1.6% of reading per kPa away from normal pressure, so a 3 kPa weather swing is about 5%. Sensirion lets you feed the SCD4x a pressure from 70,000 to 120,000 Pa, and ESPHome has a setting for it, either fixed or from a pressure sensor.

## What to do with the reading

1. Start with a fan timer from the [fresh air calculator](/tools/fresh-air-planner).
2. Watch the sensor for a day of normal cycles. Look at the peaks, not the average.
3. If peaks are over 800 ppm during fruiting, lengthen the fan run or shorten the gap. Keep an eye on humidity when you do.
4. If peaks are under 600 ppm and the box will not hold humidity, you are over ventilating. Shorten the run.
5. Set a hard limit about 800 ppm that forces the fan on, and treat the timer as the baseline.

Each species has its own numbers. The [pearl oyster](/profiles/pearl-oyster) and [king oyster](/profiles/king-oyster) profiles list the stages.

## FAQ

### Do I need a CO2 sensor to grow mushrooms?

No. Most kits do fine on an open counter or with a timer fan. A sensor helps when you run a sealed box, when your mushrooms come out with long stems and small caps, or when you want to stop guessing.

### Is an eCO2 or VOC sensor good enough?

No. Those parts calculate an equivalent value from other gases and do not detect CO2. Use an NDIR or photoacoustic NDIR sensor.

### Which CO2 sensor should I buy for an ESP32?

An SCD40 or SCD41 on an I2C breakout. Both are true CO2 sensors with an ESPHome driver. The SCD41 reads up to 5,000 ppm and is slightly more accurate under 1,000 ppm.

### How often should I calibrate it?

Check it against outdoor air when you build it, then every few months. If your sensor can run automatic calibration with weekly fresh air, leave that on. A sealed box cannot give it that.

### What CO2 level is too high for oyster mushrooms?

Sources put the target under 600 to 800 ppm, and say fruiting can stall above about 1,200 ppm.

## Sources

- [Sensirion SCD4x datasheet](https://sensirion.com/media/documents/48C4B7FB/64C134E7/Sensirion_SCD4x_Datasheet.pdf)
- [Sensirion SCD4x sensor operation guide](https://sensirion.com/media/documents/9D6E378D/6AC75EB6/CD_AN_Sensor_Operation_Guide_D1.pdf)
- [Senseair S8 LP product specification](https://paramair.de/app/uploads/2017/12/SenseAir-S8-Alarm1-004-0-0053-Specification.pdf)
- [Senseair S8 product page](https://senseair.com/product/s8/)
- [Winsen MH-Z19B user manual](https://www.winsen-sensor.com/d/files/manual/mh-z19b.pdf)
- [Winsen MH-Z19B product page (discontinued notice)](https://www.winsen-sensor.com/product/mh-z19b.html)
- [Sensirion SGP30 datasheet](https://sensirion.com/media/documents/984E0DD5/61644B8B/Sensirion_Gas_Sensors_Datasheet_SGP30.pdf)
- [ESPHome SCD4X CO2 sensor](https://esphome.io/components/sensor/scd4x/)
- [NOAA global monthly mean CO2](https://gml.noaa.gov/ccgg/trends/global.html)
- [UC ANR, Growing oyster mushrooms](https://ucanr.edu/sites/default/files/2012-05/144772.pdf)
- [Royse, Penn State, oyster mushroom production](https://mushroomcompany.com/resources/oyster/paoyster.pdf)
- [SARE and FungiAlly, Oyster mushroom cultivation guide](https://projects.sare.org/media/pdf/F/u/n/FungiAlly_Oyster_booklet_Final-1.pdf)
- [Effects of various ventilation systems on CO2 and fruiting of Pleurotus eryngii in bottles, Journal of Life Science 17(1), 2007](https://doi.org/10.5352/jls.2007.17.1.082)
