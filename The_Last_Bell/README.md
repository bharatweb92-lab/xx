# The Last Bell · 4.6.0

The ZIP contains the game source, tests and a ready-built local server.
Start with START_HERE.txt. Serve the game through Node. Opening index.html
directly will not provide a multiplayer server.

## Playing on a phone

Use landscape. Drag on the left to move and push farther to sprint.
Swipe on the right to look. Use the hand near a target. A progress ring
means hold. Crouch when sneaking and break sight before hiding.
Open Settings → Controls → Customize Touch Controls to move, resize
or hide buttons. Layouts are saved in this browser.
On a computer use WASD, mouse, Shift, C, E and F. Esc opens pause.

Create a room and share its code privately. Use Friends for requests and
invitations. Each profile belongs to a browser. Clearing site storage can
remove access. Pick a mode before readying up. Mode changes reset votes.

## Four modes

- **Door Escape** — Collect three fuses, restore the generator and power,
  then complete the longer main-gate security chain and walk through the open
  gate. The helicopter route is not available in this mode.
- **Helicopter Escape** — Restore power, complete the separate flight, radio
  and rooftop checklist, wait for the helicopter, then board on the south roof.
  The main gate is sealed in this mode. The aircraft arrives after a longer
  four-minute rescue window.
- **Survive Until Dawn** — Keep someone standing until 6 AM, after 25 minutes.
  Hiding too long gives you away. Move when the cupboard starts rattling.
- **School Bus Escape** — Follow the direction and distance to the garage.
  Inspect the bus. Open Map · Jobs (M on PC). Choose one of five repair
  lines. Split up or do all five solo. Deliver your current part before
  switching jobs. Use the hand button to pick up one tyre at a time.
  Check slot 1, then return to the bus and tap the hand or the tyre.
  Match the symbols to fit it. Repeat for the second tyre. If the carrier
  goes down or leaves, another standing teammate gets the part.
  Charge the cell, load fuel, route power,
  repair the engine, retrieve the key, lift the shutter and release the barrier.
  The carrier needs to be close for handoffs. Look for the ramp north of
  the Academy for the upper lab. Follow the direction shown on symbol panels.
  Replay flashes a puzzle pattern again. Finish the ignition test, bring
  a hose or coolant, complete the repair and transmit your departure.
  Each building has a locker inside the south wall. Hide before the ghost
  sees you. A witnessed entry lets it follow you and strike at close range.
  All standing players must board. First aboard drives. Switch lanes before
  the red obstacles. If stopped, steer clear. Passengers tap Boost when ready.
  The final road is a 3D lane-driving sequence. Match length varies with
  the repair order, teamwork, puzzle retries and chases.

## Voice

Voice is optional. Tap Voice or Mic off and grant permission. The mic stays
live from the lobby into the match if enabled. Tap LIVE to mute. Use the
channel button to choose Team or Near or mute an individual. If blocked,
allow microphone access in both browser site permissions and phone app
permissions. Open the HTTPS link directly. Try headphones to reduce echo.
Voice passes through the room server. Play with trusted teammates.

## Furniture in 4.3

Visit the ground-floor Music room in the east wing for the grand piano.
Classrooms have weathered school desks and chairs. Aim at the drawer front
and tap Use to open it. Tap again to collect any contents, then close it.
The teacher desks use wooden chests as supports. The central drawer is
interactive. The small painted drawer fronts on the supports are decorative.

Look for a pale label on hiding cupboards. Approach the doors and use
the Hide prompt. The washroom hiding spot is in the cubicle. Seeing you
enter still lets the ghost investigate. The upstairs library counter, lab
and CCTV room also use the new furniture.

Models and creator credits are included under client/public/models.
Keep FURNITURE.txt with the assets. The chest metadata lists the Sketchfab
Standard license. Check your license for the intended distribution before
publishing. The standalone build includes these assets in dist/client/models.

## School map and mobile graphics in 4.2

Tap MAP by the timer or press M. North is up. The mint arrow shows your
position and facing. Tap any active floor, then a room to set a pin.
Follow the amber line to the next staircase and the arrow under your
location after closing the map. A pin clears when you enter that room.
Select Clear pin to cancel. The match continues while the map is open.

Blue bars mark stairs. Cream marks doors, including doors you may need
to unlock. A route shows the layout and may pass through a locked door.
Gold dots mark nearby loose items you have faced with a clear line of
sight. Collected items disappear. Untouched rooms keep their secrets.
Bus Escape uses its own campus directions.

Low now targets up to 60 fps, with adaptive resolution and fewer separate
draw calls for fixed architecture and furniture. Custom caps still apply.
If you changed your settings manually, reselect Low to try this preset.

## Squad assignments · extraction modes

Multiplayer extraction gives each survivor a server-assigned personal focus.
Door Escape uses Fuse Scout, Power Engineer, Gate Technician, or Squad Support.
Helicopter Escape uses Flight Scout, Radio Engineer, Pad Technician, or Squad
Support. The HUD shows **your current job** separately from the shared objective,
and the expanded objectives panel lists the squad assignments. Once a branch is
complete, its player is guided toward the remaining work or the active exit.

Assignments are guidance, not interaction locks: teammates can still help and
hand over items. Door Escape only offers gate tasks; Helicopter Escape only
offers flight tasks. Solo practice keeps the original single-player objective
flow. The client also updates its objective HUD at a lower frequency and can
reduce resolution during severe frame drops, reducing mobile layout and
rendering work.

## Door Escape 4.2

Use the torch to search desks and shelves. Keep an eye on the battery.
The emergency reserve recharges when the beam is off. Look at a part
and tap the hand to take it. Items stay still where you find them.

G is the ground floor, 1F the first floor and B1 the basement. In the
entrance hall, the west staircase goes up. Take the east staircase down
to the basement and walk around the foot of the stairs to reach storage.
From the first floor landing, approach the west stairs from the south to
climb to the roof. The arrow points toward the stair entrance or the
current station on your floor. Walls may require a detour.

1. Install three fuses in Electrical. Collect the fuel can and the missing
   part. Trace the starter wires, repair and start the generator, balance
   the breakers, then turn on the main switch. Power unlocks the computer lab.
2. **Door Escape:** read the duty log, open the basement key safe, reset the
   CCTV interlock, and complete the additional relay and fuel-manifold checks.
   Collect the lock spindle and crowbar. Remove the chain, fit the spindle,
   activate the motor and clear a jam if needed. Walk through the open gate.
3. **Helicopter Escape:** read the library flight log, verify the flight
   manifest, unlock the radio case in the pump room, take the aerial, tune the
   radio, align and activate the rooftop beacon, and clear the landing pad.
   Wait through the four-minute rescue window. Each survivor must tap Board
   helicopter on the south roof. The landing pad stays open. Carried items are
   left just south of the pad for the rest of the team.
4. Larger groups get extra stops in either mode. Progress persists for the team
   even if a teammate disconnects. The aircraft uses an adapted engine recording
   from the existing sound bank. The target match length still needs live
   playtests.

## Hosting and building

Use Node 22.12+ and a single instance with WebSockets. In the directory
containing package.json, build with `npm ci --include=dev && npm run build`.
Start with `npm start`. The server uses PORT and serves the client on the
same origin. The health endpoint is /health. A Render blueprint is included.
Use HTTPS, refresh all clients after updates and keep one matching version.
Restarting the server ends active rooms. For durable friend profiles, set
BELL_FRIENDS_FILE to a writable file on persistent storage outside the
public directory. The local default is .bell-friends.json. Never share that file.

Run `npm run typecheck` and `npm test` after installing dependencies.
Use `npm run portable` to rebuild the bundled launcher after source edits.
With a server running locally, use `node scripts/check-lobby.mjs` for
consent, voice range and opt-out checks.

## Before inviting public players

Test two physical phones over HTTPS, including mic denial and retry, speaker
echo, reconnects and switching between lobby and play. Check frame pacing
after a full match on medium graphics. Walk past wall corners with the torch
on and off. Confirm teammates face the right direction. Finish all four
modes with normal ghost damage, time several bus runs with 2–4 players
and check the rematch. Browser emulation and scripted tests cannot establish
real device speed, sound quality or match balance.

## 4.0.1 · Bellcaster and stamina

All four modes include an optional Bellcaster. Look for cyan relics and
gold Echo rounds on the ground floor or in campus buildings. Use the hand
button near each pickup. The squad shares the Bell frame, Prism, Spirit
core and up to three rounds. Tap Assemble once the three parts are found.
Aim at the visible ghost within 16 metres and tap Fire. On a keyboard use
R to assemble or fire. A miss costs one round. Walls and shut doors block
shots. A hit buys 50 seconds before the ghost resumes patrol away from the
team. There is no friendly fire. Pickups leave regular inventory slots free.

Push the joystick about two thirds for a full walk, or to the outer edge
for a sprint. Each stamina segment lasts two seconds. Rest before the bar
empties for a quicker recovery. An exhausted player can keep walking and
will sprint again at 30% if sprint is held. Standing still recovers fastest.
Deploy client and server together and refresh every connected browser.

## 4.0.2 · Recorded sound effects

Keep the foley directory in the build. It contains eight compact MP3 files
and the complete source credits. After a tap or click the game loads them
from its own server. If a file fails to load it retries once. The affected
cues stay silent until the file is available. Refresh after a deployment.

Effects controls footsteps and impacts. Ambience controls weather, creaks,
whispers and generator noise. Jumpscare intensity also scales screams
and chase calls. The microphone and team voice settings are separate.
Rain follows the weather and becomes quieter inside campus buildings.
Headphones at a comfortable volume help with directional cues.

## 4.0.3 · Chase audio

Chase music rises as the ghost closes in. Set its level separately under
Settings → Audio → Chase music. Effects and jumpscare intensity control
the recorded screams. The music fades when the ghost loses you or is
banished. Try headphones at low volume before turning up the effects.

## 4.4.0 multiplayer lighting and ghost traps

A teammate can light your way while you conserve battery. Nearby beams
follow aim, crouch, emergency reserve and beam mode. To limit mobile cost,
up to two remote spotlights render on Low, three on Medium and five on High.
Wall and door checks use rays, so the edge of a beam can spill at a corner.
Restored room power works independently of the local torch.

AI ghosts can leave up to three iron snares while patrolling or searching.
They arm after 2.5 seconds and expire after 90 seconds. Crouch to pass.
A snap attracts attention and slows movement by 45% for three seconds.
The human ghost retains its existing trap controls. In the school a dropped
object sends the AI toward the landing spot if it can hear and reach it.
Crowbars, fuses and gate keys carry farther. A chase takes priority.

The rooftop evacuation loads a reduced AW249 Fenice with a separate rotor
when the air route advances. Model credit and changes are in
client/public/models/Fenice.txt. Keep those credits with the release.

## 4.5.0 • Listening in the dark

In Door Escape and Survive Until Dawn, try this with two players.

1. Split up near Reception. One player should stand by the brass desk bell.
   Look at it and tap Use or press E. The bell and the Music Room piano
   each have a nine-second cooldown shared across the room.
2. Move away quietly. Once awake, a patrolling ghost turns toward a sound
   before approaching. Walls and floors reduce hearing. Simultaneous
   sounds compete by strength and importance. A distant or muffled sound
   can lead to the wrong part of a room. An active chase takes priority.
3. Watch for a tilted head, steps that stop, a hand reaching at a door,
   and a bend toward the floor when the ghost sets a snare. A passing
   ghost can disturb windows, the bell or piano without chasing its own noise.
4. Crouch before crossing a snare. If a teammate is caught, face them
   within 2.2 metres on the same floor and tap Release. A wall or a closed
   door prevents assistance. The snap has already sounded.
5. Break line of sight before hiding. The ghost can search around the last
   sighting. A witnessed cupboard entry remains dangerous.

The school ghost walks toward noisy objectives. Patrol and search each
apply one movement step per tick. Late rounds extend searches and increase
pace gradually. The helicopter approach creates a rooftop noise cue.
The campus ghost uses its own outdoor route planner with a facing check,
a listening pause, pursuit and last-sighting search. The two school
distraction props are only on the school map. Human ghost controls stay
separate. Voice chat is never used as AI input.

The client uses the existing recorded sound banks. Footfalls follow distance
travelled. Pursuit audio fades between alert levels. Reuse the same version
on all clients and the server. Refresh open browser tabs after updating.
