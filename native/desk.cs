// Puts a window of Taper behind the desktop icons, and tells when nobody can see it because
// other windows cover the screen. Taper starts it and talks to it through its input and output:
//   in:   attach <window> <left> <top> <width> <height>   (in real pixels of the whole desktop)
//   out:  attached <window>, failed <window> <why>, covered <window> 0|1
// It only looks at the place and size of other windows, never at what is in them or their names.
// It ends by itself when Taper does. Build with: npm run native

using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Desk
{
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Info { public int Size; public Rect Monitor, Work; public int Flags; }
    delegate bool Each(IntPtr window, IntPtr extra);

    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
    [DllImport("user32")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint wait, out IntPtr result);
    [DllImport("user32", SetLastError = true)] static extern IntPtr SetParent(IntPtr window, IntPtr parent);
    [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, uint which);
    [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr window, int what);
    [DllImport("user32", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetLong(IntPtr window, int what, IntPtr value);
    [DllImport("user32")] static extern bool SetLayeredWindowAttributes(IntPtr window, uint key, byte alpha, uint flags);
    [DllImport("user32", SetLastError = true)] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32")] static extern int MapWindowPoints(IntPtr from, IntPtr to, ref Rect points, uint count);
    [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr extra);
    [DllImport("user32")] static extern bool IsWindow(IntPtr window);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32")] static extern IntPtr MonitorFromRect(ref Rect rect, uint flags);
    [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr monitor, ref Info info);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr window, int what, out int value, int size);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr window, int what, out Rect value, int size);

    const int STYLE = -16, EX_STYLE = -20;
    const long WS_CHILD = 0x40000000, WS_POPUP = 0x80000000, WS_EX_LAYERED = 0x80000, WS_EX_TRANSPARENT = 0x20, WS_EX_NOREDIRECTIONBITMAP = 0x200000;
    const uint NO_SIZE = 1, NO_MOVE = 2, NO_ACTIVATE = 0x10, FRAME = 0x20, SHOW = 0x40;

    class Placed { public IntPtr Window; public Rect At; public bool Covered; }
    static readonly List<Placed> placed = new List<Placed>();

    static void Say(string line)
    {
        lock (Console.Out) { Console.WriteLine(line); Console.Out.Flush(); }
    }

    static void Attach(IntPtr window, Rect at)
    {
        IntPtr ignored;
        IntPtr shell = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Progman", null);
        if (shell == IntPtr.Zero) throw new Exception("no desktop");
        // Asks Windows to split the desktop into a layer for the icons and one for the wallpaper.
        SendMessageTimeout(shell, 0x052C, (IntPtr)0xD, (IntPtr)1, 0, 2000, out ignored);

        IntPtr icons = FindWindowEx(shell, IntPtr.Zero, "SHELLDLL_DefView", null);
        bool together = icons != IntPtr.Zero && ((long)GetLong(shell, EX_STYLE) & WS_EX_NOREDIRECTIONBITMAP) != 0;
        IntPtr parent = shell, after = icons;
        if (!together)
        {
            // Older Windows: the wallpaper has a window of its own, right behind the one with the icons.
            parent = IntPtr.Zero;
            for (int tries = 0; tries < 20 && parent == IntPtr.Zero; tries++)
            {
                EnumWindows(delegate(IntPtr top, IntPtr extra)
                {
                    if (FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) parent = FindWindowEx(IntPtr.Zero, top, "WorkerW", null);
                    return parent == IntPtr.Zero;
                }, IntPtr.Zero);
                if (parent == IntPtr.Zero) Thread.Sleep(100);
            }
            after = IntPtr.Zero;
            if (parent == IntPtr.Zero) throw new Exception("no wallpaper layer");
        }

        SetLong(window, STYLE, (IntPtr)(((long)GetLong(window, STYLE) & ~WS_POPUP) | WS_CHILD));
        SetLong(window, EX_STYLE, (IntPtr)((long)GetLong(window, EX_STYLE) | WS_EX_LAYERED));
        if (SetParent(window, parent) == IntPtr.Zero && GetAncestor(window, 1) != parent) throw new Exception("refused " + Marshal.GetLastWin32Error());
        Rect inside = at;
        MapWindowPoints(IntPtr.Zero, parent, ref inside, 2);
        if (!SetWindowPos(window, after, inside.Left, inside.Top, at.Right - at.Left, at.Bottom - at.Top, NO_ACTIVATE | FRAME | SHOW)) throw new Exception("not placed " + Marshal.GetLastWin32Error());
        if (together)
        {
            IntPtr wallpaper = FindWindowEx(shell, IntPtr.Zero, "WorkerW", null);
            if (wallpaper != IntPtr.Zero) SetWindowPos(wallpaper, (IntPtr)1, 0, 0, 0, 0, NO_ACTIVATE | NO_MOVE | NO_SIZE);
        }
        SetLayeredWindowAttributes(window, 0, 255, 2);
    }

    static bool Hides(IntPtr window, Rect work)
    {
        if (!IsWindowVisible(window) || IsIconic(window)) return false;
        if (((long)GetLong(window, EX_STYLE) & (WS_EX_LAYERED | WS_EX_TRANSPARENT)) != 0) return false; // may be see-through
        int cloaked;
        if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return false;
        Rect r;
        if (DwmGetWindowAttribute(window, 9, out r, 16) != 0) return false;
        if (r.Left > work.Left + 2 || r.Top > work.Top + 2 || r.Right < work.Right - 2 || r.Bottom < work.Bottom - 2) return false;
        StringBuilder kind = new StringBuilder(64);
        GetClassName(window, kind, 64);
        string k = kind.ToString();
        return k != "Progman" && k != "WorkerW" && k != "Shell_TrayWnd" && k != "Shell_SecondaryTrayWnd";
    }

    static void Watch()
    {
        for (; ; Thread.Sleep(600))
        {
            lock (placed)
            {
                placed.RemoveAll(delegate(Placed p) { return !IsWindow(p.Window); });
                foreach (Placed p in placed)
                {
                    Rect at = p.At;
                    Info info = new Info();
                    info.Size = Marshal.SizeOf(typeof(Info));
                    if (!GetMonitorInfo(MonitorFromRect(ref at, 2), ref info)) continue;
                    bool covered = false;
                    EnumWindows(delegate(IntPtr window, IntPtr extra) { covered = Hides(window, info.Work); return !covered; }, IntPtr.Zero);
                    if (covered == p.Covered) continue;
                    p.Covered = covered;
                    Say("covered " + p.Window + " " + (covered ? 1 : 0));
                }
            }
        }
    }

    static void Main()
    {
        SetProcessDpiAwarenessContext((IntPtr)(-4));
        Thread watch = new Thread(Watch);
        watch.IsBackground = true;
        watch.Start();
        string line;
        while ((line = Console.ReadLine()) != null) // null: Taper has ended
        {
            string[] w = line.Split(' ');
            if (w.Length != 6 || w[0] != "attach") continue;
            try
            {
                Placed p = new Placed();
                p.Window = (IntPtr)long.Parse(w[1]);
                p.At.Left = int.Parse(w[2]);
                p.At.Top = int.Parse(w[3]);
                p.At.Right = p.At.Left + int.Parse(w[4]);
                p.At.Bottom = p.At.Top + int.Parse(w[5]);
                Attach(p.Window, p.At);
                lock (placed) placed.Add(p);
                Say("attached " + w[1]);
            }
            catch (Exception e) { Say("failed " + w[1] + " " + e.Message); }
        }
    }
}
