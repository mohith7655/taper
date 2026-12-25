# Taper

A desktop to-do list for Windows where every task is a candle. Its height is the time you gave it, and it burns down while you work.

![The room view: the current task's candle burns on a desk by a window, next to a wood heater](docs/room.jpg)

**[Download Taper for Windows](https://github.com/mohith7655/taper/releases/latest)**. It's free, needs no account and sends nothing anywhere.

## Install

1. Download `Taper-…-windows-x64.zip` from the [latest release](https://github.com/mohith7655/taper/releases/latest).
2. Unzip it into a folder of your own, such as `Documents`. Taper keeps your tasks beside the program, so `Program Files` won't work.
3. Open `Taper.exe`.

Windows may say "Windows protected your PC", because the program isn't signed with a paid certificate. Choose **More info**, then **Run anyway**, or [build it yourself](#build-it-yourself) from this code.

Taper is made for 64-bit Windows and has been tested on Windows 11.

## A tour

### Add a task and light it

![The list on the left, one candle per task on the right](docs/flat.png)

Type a task and pick a time, or type both at once: `Read chapter 4, 40 min`. `1h30` and `45m` work too. Press play and its candle starts to burn. Only one burns at a time, and pausing keeps the time so far.

- **No limit** counts up instead of down. Those candles stand in a glass.
- **When time is up**, a bell rings and the window comes forward. Mark the task done or add 5 minutes.
- **Finished tasks** stay as melted stubs, so you can see what you got through.

### Look at the candles in four ways

| 3D | All candles |
| --- | --- |
| ![Candles close up in 3D](docs/3d.jpg) | ![Every candle on steps, grouped by subject](docs/all-candles.jpg) |
| The chosen candle and its neighbours, close up. | Every task on steps, grouped by subject, with what is left of each. |

**Flat** is the simple view above, and **Room** is the one at the top of this page. Subjects come from the names: `Biology Ch 3 Evolution` and `Biology Ch 4 Ecology` stand together under Biology.

### Choose the weather

| Storm at night | Snow in the morning |
| --- | --- |
| ![The room during a storm at night, with lightning](docs/storm.jpg) | ![The room on a snowy morning](docs/snow.jpg) |

The room follows the clock or stays at the hour you set. The weather is clear, cloudy, rain, storm, snow or fog. You choose it; it isn't a forecast.

### Put the room on your desktop

![The room as a wallpaper, with the running task and its time](docs/desktop.jpg)

The room can sit behind your windows and icons, on one screen or two, with the running task and its time. It covers your own wallpaper only while Taper is open, and stops drawing while a window covers it.

### Switch everything on or off

![The control panel, with switches for the desktop, candles, heater, time, weather and sounds](docs/controls.jpg)

**Controls** has the desktop room, how many candles are shown, the wood heater, the hour and the weather. The sounds are there too, in three groups with their own switch and volume: rain, wind and thunder; birds, crickets and an owl; and the fire. They are off until you turn on **Play sounds**.

### See where the time went

| History | Mini window |
| --- | --- |
| ![Time spent per task for each day](docs/history.jpg) | ![A small window with one candle and the time left](docs/mini.png) |
| What you worked on each day and for how long. | One small candle that stays on top of other windows. |

## Keys and mouse

| Keys | What they do |
| --- | --- |
| Space | Start or pause the selected task |
| Ctrl+N | New task |
| Ctrl+M | Mini window and back |
| Alt+Up, Alt+Down | Move the task (or drag it) |
| Left, Right | Next candle, after clicking in 3D or All candles |
| Esc | Close the editor |

| Mouse, in 3D, All candles and Room | What it does |
| --- | --- |
| Point | Name and time of a candle |
| Click | Choose it |
| Double-click | Start or pause it |
| Drag | Turn the view |
| Shift+drag, or drag with the right button | Move the view |
| Wheel | Closer or further away |
| Double-click beside the candles | Back to the normal view |

## Your tasks

They are in `data\tasks.json` beside `Taper.exe`. Copy that file to back them up. To update Taper, close it, unzip the new version and move your `data` folder into it.

- Closing Taper or putting the PC to sleep pauses the timer and keeps the time so far.
- To keep the tasks in another folder, put a file named `data-folder.txt` beside `Taper.exe` with the folder's full path in it. If that drive isn't connected, Taper says so and waits.
- The browser engine inside Taper keeps scratch files in `Taper` in the Windows TEMP folder. You can delete them while Taper is closed.

## Build it yourself

You need Windows and [Node.js](https://nodejs.org) 22.12 or newer.

```
git clone https://github.com/mohith7655/taper.git
cd taper
npm install
npm start
```

| Command | What it does |
| --- | --- |
| `npm start` | Runs Taper from the source |
| `npm test` | Checks the timer, the layout, the room and the saving |
| `npm run package` | Builds `dist\Taper-win32-x64\Taper.exe` |
| `npm run web` | Builds a version for the browser in `dist\web` |
| `npm run native` | Builds the helper that puts the room on the desktop |
| `npm run icon` | Makes the icon again from `assets/icon.svg` |

Run from the source, or from `dist` inside the project, Taper keeps its tasks in the project's `data` folder, which git ignores.

## How it is put together

Taper is plain JavaScript on [Electron](https://www.electronjs.org), without a framework or any 3D or sound library. The scene is drawn with WebGL 2, and every sound is made in code with Web Audio.

| File | What it does |
| --- | --- |
| `main.js` | The windows, reading and saving, notifications |
| `store.js` | Saves in the background, so a slow drive never holds up the window |
| `wallpaper.js`, `native/desk.cs` | Put the room behind the desktop icons |
| `src/model.js` | Tasks, the timer and the history |
| `src/app.js` | The list, the editor and everything you click |
| `src/candle.js` | The flat candles |
| `src/arrange.js` | Where each candle stands, grouped by subject |
| `src/scene.js`, `src/shaders.js`, `src/gl.js` | The 3D drawing |
| `src/stage.js` | Hands the tasks to the 3D scene and writes the names over it |
| `src/room.js`, `src/stove.js` | Light, hour and weather; the wood heater |
| `src/sounds.js`, `src/bell.js` | Rain, wind, thunder, animals, fire and the bell |
| `src/controls.js` | The control panel |
| `web/` | What the browser version needs instead of `main.js` |
| `test/` | Tests that run with plain Node |

Taper draws in 3D only while something moves or burns, or while the room is shown. A PC that can't do this shows the flat candles.

## License

[MIT](LICENSE): use it, change it and share it. The fonts, Hedvig Letters Serif and Familjen Grotesk, are under the SIL Open Font License (see `src/fonts`).
