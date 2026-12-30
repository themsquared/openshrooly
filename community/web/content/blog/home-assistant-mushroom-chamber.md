---
title: Home Assistant for a mushroom chamber: alerts and automations
h1: Home Assistant for a mushroom chamber: dashboards, alerts and automations
description: Connect an ESPHome mushroom fruiting chamber to Home Assistant. Copy a dashboard, humidity and CO2 alerts, and an automation that follows a grow profile.
date: 2026-12-30
updated: 2026-12-30
category: Chamber builds
answer: Add your ESPHome mushroom chamber to Home Assistant through the ESPHome integration, then build a dashboard and alerts from its sensors. Leave humidity, fan and light control on the ESP32, and use Home Assistant to watch the chamber and switch stages. For pearl oyster, our profile is 14 days of colonization at 90% humidity, 5 days of pinning at 93% and 10 days of fruiting at 88%. The copy and paste examples below show those readings, warn you about dry air or high CO2, and change stages on that schedule.
species: pearl-oyster, lions-mane, shiitake
related:
  - Build a fruiting chamber with an ESP32 and ESPHome | /blog/esp32-esphome-mushroom-fruiting-chamber
  - Humidity and fresh air for mushrooms | /guides/humidity-and-fresh-air
  - Grow timeline | /tools/grow-timeline
  - Fresh air planner | /tools/fresh-air-planner
  - CO2 sensor for a mushroom chamber | /blog/co2-sensor-for-mushroom-chamber
  - Shroom Labs docs | /docs
  - Install on a Shrooly | /install
  - Pearl oyster growing profile | /profiles/pearl-oyster
howto: How to set up Home Assistant for a mushroom chamber
---

## Let the ESP32 run the chamber

The examples here use the board from our [ESP32 and ESPHome fruiting chamber build](/blog/esp32-esphome-mushroom-fruiting-chamber). That board runs its own humidity, fan and light loops. Its Stage select loads the colonization, pinning or fruiting settings from our [pearl oyster profile](/profiles/pearl-oyster).

- **Colonization, 14 days:** 90% humidity, fan for 15 seconds every 60 minutes at 20%, no light, room at 24 °C (75 °F).
- **Pinning, 5 days:** 93% humidity, fan for 35 seconds every 15 minutes at 35%, 12 hours of light, room at 18 °C (64 °F).
- **Fruiting, 10 days:** 88% humidity, fan for 40 seconds every 10 minutes at 45%, 12 hours of light, room at 16 °C (61 °F).

That build has no heater or cooler, so keep the chamber in a room near the temperature for each stage. The [grow timeline](/tools/grow-timeline) turns these stage lengths into dates.

Home Assistant should pick the stage, not fight the board over the humidifier. If both switch the same device, it gets hard to tell why the chamber is wet or dry. The alerts below only send messages.

## How to set up Home Assistant for a mushroom chamber

1. Flash the ESP32 with the YAML from the ESP32 and ESPHome build, and connect it to the same network as Home Assistant.
2. In Home Assistant, open Settings, then Devices & services. Add the discovered ESPHome device, or add the ESPHome integration yourself and enter the board's address. Enter the API encryption key if Home Assistant asks for it.
3. Open Settings, then Devices & services, then Entities, and compare the chamber's entity IDs with the list below. Rename them to match, or change the IDs in each example.
4. Make a new dashboard under Settings, then Dashboards, and add the dashboard card below.
5. Add each automation under Settings, then Automations & scenes. Create a new automation, choose Edit in YAML from its menu, paste the example and save.
6. Test the alerts with an empty chamber before you put a block in.

To copy an automation, paste everything in its code block into the YAML editor. Do not edit `automations.yaml` by hand. Home Assistant's docs say the UI manages that file. The examples use the current `triggers`, `conditions` and `actions` keys. If you find an older tutorial with `trigger`, `condition` and `action` at the top, or with `service` instead of `action`, it is using the older syntax.

## Check the entity IDs

The build names the device `fruiting-chamber`, with the friendly name `Fruiting chamber`. Each line below gives the name in the ESPHome YAML and the entity ID Home Assistant usually creates when the device has no area.

- Humidity: `sensor.fruiting_chamber_humidity`
- Temperature: `sensor.fruiting_chamber_temperature`
- CO2: `sensor.fruiting_chamber_co2`
- Stage: `select.fruiting_chamber_stage`
- Auto mode: `switch.fruiting_chamber_auto_mode`
- Humidifier: `switch.fruiting_chamber_humidifier`
- Grow light: `light.fruiting_chamber_grow_light`
- Target humidity: `number.fruiting_chamber_target_humidity`
- CO2 limit: `number.fruiting_chamber_co2_limit`

Current Home Assistant versions put the area at the front of new entity IDs by default, so a device in an area called Basement will have different IDs. Trust the IDs on your Entities page. If you built the chamber without a CO2 sensor, delete every line and card that mentions `co2`, and skip the CO2 alert.

## A dashboard for the chamber

This card puts the readings at the top, the controls in the middle and recent history at the bottom. Edit your new dashboard, add a card such as an Entities card, open its code editor and replace the contents with this YAML.

```yaml
type: vertical-stack
title: Fruiting chamber
cards:
  - type: gauge
    name: Humidity
    entity: sensor.fruiting_chamber_humidity
    min: 60
    max: 100
    segments:
      - from: 0
        color: var(--error-color)
      - from: 83
        color: var(--success-color)
      - from: 96
        color: var(--warning-color)
  - type: gauge
    name: CO2
    entity: sensor.fruiting_chamber_co2
    min: 0
    max: 2000
    segments:
      - from: 0
        color: var(--success-color)
      - from: 800
        color: var(--warning-color)
      - from: 1200
        color: var(--error-color)
  - type: tile
    entity: sensor.fruiting_chamber_temperature
    name: Temperature
  - type: entities
    title: Controls
    show_header_toggle: false
    entities:
      - entity: select.fruiting_chamber_stage
        name: Stage
      - entity: switch.fruiting_chamber_auto_mode
        name: Auto mode
      - entity: number.fruiting_chamber_target_humidity
        name: Target humidity
      - entity: number.fruiting_chamber_co2_limit
        name: CO2 limit
      - entity: switch.fruiting_chamber_humidifier
        name: Humidifier
      - entity: light.fruiting_chamber_grow_light
        name: Grow light
  - type: history-graph
    title: Humidity, last 24 hours
    hours_to_show: 24
    entities:
      - entity: sensor.fruiting_chamber_humidity
        name: Humidity
      - entity: number.fruiting_chamber_target_humidity
        name: Target
  - type: history-graph
    title: CO2, last 24 hours
    hours_to_show: 24
    entities:
      - entity: sensor.fruiting_chamber_co2
        name: CO2
```

The humidity gauge runs from 60 to 100%. The build lets you set a humidity target from 60 to 96%. Its colors are only a guide. The low edge, 83%, is 5 points under the 88% fruiting target. The ESP32 itself runs the fan when humidity goes over 96%.

The CO2 gauge turns to a warning color at 800 ppm, the build's default CO2 limit, and red at 1,200 ppm. The SARE funded oyster guide says to keep CO2 under 800 ppm and says oysters may not fruit above about 1,200 ppm. The top of the gauge, 2,000 ppm, is the highest CO2 limit the build lets you set.

Look at the graphs after the humidifier and fan change over. If humidity keeps dropping each time the fan runs and does not come back, the box may leak or the fan may run too long. Our [humidity and fresh air guide](/guides/humidity-and-fresh-air) and the [fresh air planner](/tools/fresh-air-planner) help you sort that out. Home Assistant keeps detailed history for 10 days by default.

## Alerts for humidity and CO2

Install the Home Assistant Companion app on your phone and allow notifications. Then replace `notify.mobile_app_my_phone` in each example with your phone's action, which starts with `notify.mobile_app_`.

The wait times and the 5 point margin below are starting settings. Change them after you have watched your own chamber for a while. Opening the lid drops humidity for a short time, and waiting keeps that from buzzing your phone.

### Low humidity

This alert compares the reading with the current target, so it follows the stage. During pinning the target is 93%, and the alert starts timing below 88%. During fruiting the target is 88%, and the alert starts timing below 83%.

```yaml
alias: Fruiting chamber low humidity
triggers:
  - trigger: template
    value_template: >-
      {{ is_state('switch.fruiting_chamber_auto_mode', 'on')
         and has_value('sensor.fruiting_chamber_humidity')
         and has_value('number.fruiting_chamber_target_humidity')
         and (states('sensor.fruiting_chamber_humidity') | float(0))
             < (states('number.fruiting_chamber_target_humidity') | float(0)) - 5 }}
    for:
      minutes: 30
actions:
  - action: notify.mobile_app_my_phone
    data:
      title: Fruiting chamber is drying out
      message: >-
        Humidity is {{ states('sensor.fruiting_chamber_humidity') | float(0) | round(0) | int }}%.
        The target is {{ states('number.fruiting_chamber_target_humidity') | float(0) | round(0) | int }}%.
        Check the water and the humidifier.
mode: single
```

The `has_value` checks stop a missing reading from looking like dry air. With nothing reporting, converting the state with a fallback of 0 would send a false low humidity alert. A separate offline alert, further down, covers missing readings. The automation also stays quiet when Auto mode is off.

### High humidity

```yaml
alias: Fruiting chamber high humidity
triggers:
  - trigger: numeric_state
    entity_id: sensor.fruiting_chamber_humidity
    above: 96
    for:
      minutes: 30
conditions:
  - condition: state
    entity_id: switch.fruiting_chamber_auto_mode
    state: "on"
actions:
  - action: notify.mobile_app_my_phone
    data:
      title: Fruiting chamber is too wet
      message: "Humidity has been over 96% for 30 minutes. Check the humidifier and move the sensor if mist is landing on it."
mode: single
```

The 96% mark is where the ESP32 already runs the fan to dry the box. If humidity stays there for half an hour, check whether the humidifier is stuck on and whether the sensor is getting wet.

### High CO2

```yaml
alias: Fruiting chamber high CO2
triggers:
  - trigger: template
    value_template: >-
      {{ is_state('switch.fruiting_chamber_auto_mode', 'on')
         and states('select.fruiting_chamber_stage') in ['Pinning', 'Fruiting']
         and has_value('sensor.fruiting_chamber_co2')
         and has_value('number.fruiting_chamber_co2_limit')
         and (states('sensor.fruiting_chamber_co2') | float(0))
             > (states('number.fruiting_chamber_co2_limit') | float(0)) }}
    for:
      minutes: 30
actions:
  - action: notify.mobile_app_my_phone
    data:
      title: Fruiting chamber CO2 is high
      message: >-
        CO2 is {{ states('sensor.fruiting_chamber_co2') | float(0) | round(0) | int }} ppm.
        Check that the fan runs and that the air holes are clear.
mode: single
```

This one only runs during pinning and fruiting. University of California guidance gives much higher CO2 during oyster colonization, then less than 600 ppm at pinning and cropping. That is stricter than our build's default. If you want the fan to react sooner, lower the CO2 limit on the dashboard. The ESP32 accepts 500 to 2,000 ppm. Longer stems and smaller caps on oysters are another sign to look at fresh air. See [long, leggy mushroom stems](/guides/leggy-mushroom-stems).

The CO2 sensor itself has limits. Sensirion rates the SCD4x for non condensing air from 0 to 95% RH, so keep it out of the mist. More on choosing and mounting one is in [CO2 sensor for a mushroom chamber](/blog/co2-sensor-for-mushroom-chamber).

### Chamber offline

```yaml
alias: Fruiting chamber offline
triggers:
  - trigger: template
    value_template: "{{ not is_number(states('sensor.fruiting_chamber_humidity')) }}"
    for:
      minutes: 15
actions:
  - action: notify.mobile_app_my_phone
    data:
      title: Fruiting chamber has no humidity reading
      message: "Home Assistant has had no humidity reading for 15 minutes. Check the chamber's power, Wi-Fi and humidity sensor."
mode: single
```

### What these alerts will not catch

Each alert sends a message once, when the problem has lasted for the wait time. It resets after the reading goes back to normal. If a problem is already there when Home Assistant sets up a template trigger, that trigger waits until the condition has been false and then true again. Reloading automations or restarting Home Assistant also resets a wait that is already timing. Check the dashboard after a restart.

To check that the offline alert reaches your phone, shorten its wait to 1 minute, save it, unplug the empty chamber's board and wait. Then plug the board back in and put the wait back to 15 minutes.

If you do not want phone alerts, use a notification inside Home Assistant instead. Replace the whole action, from `- action:` to the end of its `data`, with this, and give each alert its own `notification_id`:

```yaml
- action: persistent_notification.create
  data:
    title: Check the fruiting chamber
    message: The fruiting chamber needs attention. Open its dashboard.
    notification_id: fruiting_chamber_alert
```

## Automate the grow profile

Colonized blocks do not all finish on the same day. The safest way to change stages is to look at the block and pick the next stage on the dashboard. If you want Home Assistant to follow the dates, use the automation below and turn it off when the block needs more or less time.

### Add the start date and a switch for the schedule

Add these helpers to `configuration.yaml`. If that file already has `input_datetime:` or `input_boolean:`, add only the indented lines under the existing key. Then restart Home Assistant.

```yaml
input_datetime:
  mushroom_grow_start:
    name: Mushroom grow start
    has_date: true
    has_time: false

input_boolean:
  mushroom_grow_auto:
    name: Mushroom grow automatic stages
```

Both helpers keep their values across a restart. The schedule starts off. Leave it off until you have set the start date.

### Change stages by date

The day you enter counts as day 0. After 14 days the automation picks Pinning. After 5 more days, on day 19, it picks Fruiting. This matches the [pearl oyster profile](/profiles/pearl-oyster).

```yaml
alias: Fruiting chamber follow pearl oyster profile
triggers:
  - trigger: time_pattern
    minutes: "/15"
  - trigger: homeassistant
    event: start
  - trigger: state
    entity_id:
      - input_datetime.mushroom_grow_start
      - input_boolean.mushroom_grow_auto
      - select.fruiting_chamber_stage
conditions:
  - condition: state
    entity_id: input_boolean.mushroom_grow_auto
    state: "on"
  - condition: template
    value_template: >-
      {{ has_value('input_datetime.mushroom_grow_start')
         and states('select.fruiting_chamber_stage') in ['Colonization', 'Pinning', 'Fruiting'] }}
actions:
  - variables:
      wanted_stage: >-
        {% set day = (now().date() - strptime(states('input_datetime.mushroom_grow_start'), '%Y-%m-%d').date()).days %}
        {{ 'Inactive' if day < 0 or day >= 29
           else ('Colonization' if day < 14
           else ('Pinning' if day < 19 else 'Fruiting')) }}
  - if:
      - condition: template
        value_template: >-
          {{ wanted_stage in ['Colonization', 'Pinning', 'Fruiting']
             and not is_state('select.fruiting_chamber_stage', wanted_stage) }}
    then:
      - action: select.select_option
        target:
          entity_id: select.fruiting_chamber_stage
        data:
          option: "{{ wanted_stage }}"
      - action: notify.mobile_app_my_phone
        data:
          title: Fruiting chamber changed stage
          message: "The chamber was told to change to {{ wanted_stage }}. Check the block and the room temperature."
mode: single
```

The automation checks every 15 minutes. If the chamber is offline, it does nothing and tries again later, including when the Stage entity comes back online. That check matters because Home Assistant skips an unavailable target without failing the automation. The automation only changes the stage when the current stage is different, so tuning a single setting during a stage does not get overwritten.

It also overrides a stage you pick by hand while the schedule is on. Turn the schedule off first if you want to move early because pins have appeared, or wait longer because the block is not fully white. At day 29, the end of the fruiting stage, the schedule stops changing the chamber. Harvest when the caps flatten and the edges just begin to turn up, as the pearl oyster profile describes. Turn the schedule off before you put in a new block, set the new start date, then turn it on again.

Add this card to the dashboard to control it:

```yaml
type: entities
title: Grow schedule
show_header_toggle: false
entities:
  - entity: input_datetime.mushroom_grow_start
    name: Grow start date
  - entity: input_boolean.mushroom_grow_auto
    name: Automatic stage changes
```

### Change the CO2 limit with the stage

If you want different CO2 limits for pinning and fruiting, this automation sets the limit when the stage changes. It works whether you change the stage by hand or with the schedule. The values below are examples: 600 ppm for pinning, the level in the University of California guide, and 800 ppm for fruiting, the build's default. The CO2 limit does not change when the ESP32's Stage select loads a stage.

```yaml
alias: Fruiting chamber CO2 limit by stage
triggers:
  - trigger: state
    entity_id: select.fruiting_chamber_stage
    to:
      - Pinning
      - Fruiting
actions:
  - action: number.set_value
    target:
      entity_id: number.fruiting_chamber_co2_limit
    data:
      value: "{{ 600 if is_state('select.fruiting_chamber_stage', 'Pinning') else 800 }}"
mode: single
```

Notice that this also runs if the chamber comes back online into Pinning or Fruiting, because the trigger only looks at the new state. That resets any limit you had changed by hand. If you often tune the limit yourself, skip this automation.

### Use another species

Our [lion's mane profile](/profiles/lions-mane) is 16 days of colonization, 5 days of pinning at 94% humidity and 12 days of fruiting at 90%. Our [shiitake profile](/profiles/shiitake) adds a browning stage and a cold shock outside the chamber, so the three stage schedule does not fit it as written.

For lion's mane, first copy its values into the Stage select in the ESP32 YAML. Then change the day numbers in the schedule: Pinning starts on day 16, Fruiting on day 21, and the grow ends on day 33.

## If Home Assistant or Wi-Fi goes down

The ESP32 does not need Home Assistant to switch the humidifier, fan or light. Only the alerts and the scheduled stage changes stop while Home Assistant is down.

ESPHome does restart the board by default after 15 minutes with no connected API client, and after 15 minutes with no Wi-Fi. The restarts help the board recover from a stuck connection. The build turns every load off at boot, and Auto mode tries to restore its previous state. Our own firmware for supported chambers turns off the API restart by setting `reboot_timeout: 0s`. If your Home Assistant server is often down for a long time, you can add the same line under the existing `api:` key in the ESP32 YAML:

```yaml
api:
  encryption:
    key: !secret api_key
  reboot_timeout: 0s
```

Edit the `api:` block you already have. Do not add a second one.

## A Shrooly running our firmware

If you have a Shrooly, you can [install our firmware](/install) and add that chamber through the same ESPHome integration. The chamber makes its own encryption key. Sign in at `/security` on the chamber's local web page to copy it.

Do not paste the DIY dashboard onto a Shrooly without changing the IDs. Our firmware publishes Humidity, Temperature and Water Level sensors, and a Target Humidity number. Its Grow Phase select only changes what the display shows. It does not change humidity, fan or light. To run a full profile on a Shrooly, send the profile from a Hub as described in our [docs](/docs), and use Home Assistant for the dashboard and alerts.

## FAQ

### Does Home Assistant work with an ESPHome mushroom chamber without the internet?

Yes, on your local network. Home Assistant talks to ESPHome devices directly through the native API, and the ESP32 runs its own control loops. The light schedule in our build uses an internet time server to set its clock.

### Why does my dashboard card say the entity was not found?

The entity ID in the card does not match your Home Assistant. Look up the right ID under Settings, then Devices & services, then Entities. An area name at the front of the ID is a common difference.

### Can I get alerts if the humidifier runs out of water?

Yes, indirectly. The low humidity alert tells you the chamber is drying out, which is what happens when the mist maker runs dry. The DIY build has no water level sensor.

### Should Home Assistant switch the humidifier directly?

Leave that to the ESP32 if you built the chamber from our ESPHome example. The board already controls humidity with minimum on and off times and turns the humidifier off if the sensor stops reporting.

### Do I have to change stages automatically?

No. Picking the stage by hand is fine and lets you go by what the block looks like. The dashboard and the humidity alerts work either way.

## Sources

- [Shroom Labs pearl oyster grow profile](https://shroomlabs.io/profiles/pearl-oyster)
- [Shroom Labs lion's mane grow profile](https://shroomlabs.io/profiles/lions-mane)
- [Shroom Labs shiitake grow profile](https://shroomlabs.io/profiles/shiitake)
- [OpenShrooly firmware configuration](https://github.com/themsquared/openshrooly/blob/main/esphome/openshrooly.yaml)
- [OpenShrooly firmware sensors](https://github.com/themsquared/openshrooly/blob/main/esphome/components/sensors.yaml)
- [OpenShrooly firmware selects](https://github.com/themsquared/openshrooly/blob/main/esphome/components/selects.yaml)
- [OpenShrooly firmware controls](https://github.com/themsquared/openshrooly/blob/main/esphome/components/controls.yaml)
- [OpenShrooly firmware: connecting Home Assistant](https://github.com/themsquared/openshrooly/blob/main/docs/SECURITY.md)
- [Home Assistant ESPHome integration](https://www.home-assistant.io/integrations/esphome/)
- [Home Assistant entity IDs](https://www.home-assistant.io/docs/configuration/customizing-entities/)
- [Home Assistant managing dashboards](https://www.home-assistant.io/dashboards/dashboards/)
- [Home Assistant vertical stack card](https://www.home-assistant.io/dashboards/vertical-stack/)
- [Home Assistant gauge card](https://www.home-assistant.io/dashboards/gauge/)
- [Home Assistant tile card](https://www.home-assistant.io/dashboards/tile/)
- [Home Assistant entities card](https://www.home-assistant.io/dashboards/entities/)
- [Home Assistant history graph card](https://www.home-assistant.io/dashboards/history-graph/)
- [Home Assistant recorder](https://www.home-assistant.io/integrations/recorder/)
- [Home Assistant automations in YAML](https://www.home-assistant.io/docs/automation/yaml/)
- [Home Assistant automation editor](https://www.home-assistant.io/docs/automation/editor/)
- [Home Assistant template trigger](https://www.home-assistant.io/triggers/template/)
- [Home Assistant numeric state trigger](https://www.home-assistant.io/triggers/numeric_state/)
- [Home Assistant state trigger](https://www.home-assistant.io/triggers/state/)
- [Home Assistant time pattern trigger](https://www.home-assistant.io/triggers/time_pattern/)
- [Home Assistant start trigger](https://www.home-assistant.io/triggers/homeassistant/)
- [Home Assistant template states](https://www.home-assistant.io/docs/templating/states/)
- [Home Assistant template dates and times](https://www.home-assistant.io/docs/templating/dates-and-times/)
- [Home Assistant if-then action](https://www.home-assistant.io/building-blocks/if/)
- [Home Assistant variables](https://www.home-assistant.io/building-blocks/variables/)
- [Home Assistant building blocks](https://www.home-assistant.io/docs/automation/building-blocks/)
- [Home Assistant select option action](https://www.home-assistant.io/actions/select.select_option/)
- [Home Assistant number set value action](https://www.home-assistant.io/actions/number.set_value/)
- [Home Assistant date and time helper](https://www.home-assistant.io/integrations/input_datetime/)
- [Home Assistant toggle helper](https://www.home-assistant.io/integrations/input_boolean/)
- [Home Assistant Companion app notifications](https://companion.home-assistant.io/docs/notifications/notifications-basic/)
- [Home Assistant persistent notifications](https://www.home-assistant.io/actions/persistent_notification.create/)
- [ESPHome native API](https://esphome.io/components/api/)
- [ESPHome Wi-Fi](https://esphome.io/components/wifi/)
- [ESPHome switches](https://esphome.io/components/switch/)
- [Sensirion SCD4x datasheet](https://sensirion.com/media/documents/48C4B7FB/64C134E7/Sensirion_SCD4x_Datasheet.pdf)
- [UC ANR, Cultivating Mushrooms on Small Family Farms](https://ucanr.edu/sites/default/files/2012-05/144772.pdf)
- [SARE and FungiAlly, Oyster mushroom cultivation guide](https://projects.sare.org/media/pdf/F/u/n/FungiAlly_Oyster_booklet_Final-1.pdf)
