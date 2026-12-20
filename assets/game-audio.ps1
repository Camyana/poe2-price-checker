# The game's own sound for the Map history's recordings (src/main/map-recorder.ts).
#
#   -Find             prints "<process id>`t<window handle>" of the game's window and exits
#                     (nothing when the game isn't running).
#   -GamePid <pid>    writes the sound of that process (and its children) to stdout as
#                     48 kHz 16-bit stereo PCM, for ffmpeg to read, until stdout closes,
#                     the game exits or the app (-ParentPid) is gone. Silence fills the
#                     quiet stretches, so the sound always keeps up with the video.
#                     "ready" or "error: ..." goes to stderr once capture starts or fails.
#
# Uses Windows' process loopback (Windows 10 2004 / build 20348 and newer), so voice
# chat, music and other apps never end up in a recording. Run it with -MTA: the
# audio interfaces are made and used on the same (multithreaded) apartment.
param([switch]$Find, [int]$GamePid = 0, [int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'

if ($Find) {
  $game = Get-Process -Name 'PathOfExile*' -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
    Select-Object -First 1
  if ($game) { [Console]::Out.WriteLine("$($game.Id)`t$([Int64]$game.MainWindowHandle)") }
  exit 0
}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class Poe2pcGameAudio {
  [StructLayout(LayoutKind.Sequential)]
  struct ActivationParams {
    public int ActivationType;        // 1 = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
    public uint TargetProcessId;
    public int ProcessLoopbackMode;   // 0 = the process and its children
  }

  [StructLayout(LayoutKind.Explicit, Size = 24)]
  struct PropVariantBlob {
    [FieldOffset(0)] public ushort vt;          // VT_BLOB = 65
    [FieldOffset(8)] public uint cbSize;
    [FieldOffset(16)] public IntPtr pBlobData;
  }

  [StructLayout(LayoutKind.Sequential, Pack = 2)]
  struct WaveFormatEx {
    public ushort wFormatTag;
    public ushort nChannels;
    public uint nSamplesPerSec;
    public uint nAvgBytesPerSec;
    public ushort nBlockAlign;
    public ushort wBitsPerSample;
    public ushort cbSize;
  }

  [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioClient {
    [PreserveSig] int Initialize(int shareMode, uint streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
    [PreserveSig] int GetBufferSize(out uint frames);
    [PreserveSig] int GetStreamLatency(out long latency);
    [PreserveSig] int GetCurrentPadding(out uint frames);
    [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
    [PreserveSig] int GetMixFormat(out IntPtr format);
    [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
    [PreserveSig] int Start();
    [PreserveSig] int Stop();
    [PreserveSig] int Reset();
    [PreserveSig] int SetEventHandle(IntPtr handle);
    [PreserveSig] int GetService([MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
  }

  [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioCaptureClient {
    [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
    [PreserveSig] int ReleaseBuffer(uint frames);
    [PreserveSig] int GetNextPacketSize(out uint frames);
  }

  [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IActivateAudioInterfaceAsyncOperation {
    void GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
  }

  [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IActivateAudioInterfaceCompletionHandler {
    void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
  }

  [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IAgileObject { }

  public class Completion : IActivateAudioInterfaceCompletionHandler, IAgileObject {
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public int Result;
    public object Interface;
    public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation) {
      operation.GetActivateResult(out Result, out Interface);
      Done.Set();
    }
  }

  [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
  static extern void ActivateAudioInterfaceAsync(
    [MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
    [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
    IntPtr activationParams,
    IActivateAudioInterfaceCompletionHandler completionHandler,
    out IActivateAudioInterfaceAsyncOperation operation);

  const uint LOOPBACK = 0x00020000;
  const uint AUTOCONVERTPCM = 0x80000000;
  const uint SRC_DEFAULT_QUALITY = 0x08000000;
  const int RATE = 48000;
  const int FRAME_BYTES = 4;

  static bool Alive(int pid) {
    if (pid <= 0) return true;
    try {
      using (Process p = Process.GetProcessById(pid)) return !p.HasExited;
    } catch {
      return false;
    }
  }

  static IAudioClient Activate(int gamePid) {
    ActivationParams p = new ActivationParams();
    p.ActivationType = 1;
    p.TargetProcessId = (uint)gamePid;
    p.ProcessLoopbackMode = 0;
    IntPtr pParams = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(ActivationParams)));
    IntPtr pVariant = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(PropVariantBlob)));
    try {
      Marshal.StructureToPtr(p, pParams, false);
      PropVariantBlob v = new PropVariantBlob();
      v.vt = 65;
      v.cbSize = (uint)Marshal.SizeOf(typeof(ActivationParams));
      v.pBlobData = pParams;
      Marshal.StructureToPtr(v, pVariant, false);
      Completion done = new Completion();
      IActivateAudioInterfaceAsyncOperation op;
      ActivateAudioInterfaceAsync("VAD\\Process_Loopback", typeof(IAudioClient).GUID, pVariant, done, out op);
      if (!done.Done.WaitOne(5000)) throw new TimeoutException("the sound device did not answer");
      if (done.Result < 0) Marshal.ThrowExceptionForHR(done.Result);
      return (IAudioClient)done.Interface;
    } finally {
      Marshal.FreeHGlobal(pVariant);
      Marshal.FreeHGlobal(pParams);
    }
  }

  static void Check(int hr, string what) {
    if (hr < 0) throw new InvalidOperationException(what + " failed (0x" + hr.ToString("X8") + ")");
  }

  public static void Run(int gamePid, int parentPid) {
    TextWriter err = Console.Error;
    IAudioClient client;
    IAudioCaptureClient capture;
    try {
      client = Activate(gamePid);
      WaveFormatEx f = new WaveFormatEx();
      f.wFormatTag = 1;
      f.nChannels = 2;
      f.nSamplesPerSec = RATE;
      f.wBitsPerSample = 16;
      f.nBlockAlign = FRAME_BYTES;
      f.nAvgBytesPerSec = RATE * FRAME_BYTES;
      IntPtr pFormat = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WaveFormatEx)));
      try {
        Marshal.StructureToPtr(f, pFormat, false);
        Check(client.Initialize(0, LOOPBACK | AUTOCONVERTPCM | SRC_DEFAULT_QUALITY, 2000000, 0, pFormat, IntPtr.Zero), "Initialize");
      } finally {
        Marshal.FreeHGlobal(pFormat);
      }
      object service;
      Check(client.GetService(typeof(IAudioCaptureClient).GUID, out service), "GetService");
      capture = (IAudioCaptureClient)service;
      Check(client.Start(), "Start");
    } catch (Exception e) {
      err.WriteLine("error: " + e.Message);
      err.Flush();
      return;
    }
    err.WriteLine("ready");
    err.Flush();

    // Capturing and writing are apart. Whoever reads stdout can stall for a moment (the
    // app busy reading the screen, ffmpeg busy), and a capture that waited on it lost
    // that much sound, which the silence below then filled: a gap of about 0.4 s every
    // 3 s while the screen was read, and nearly all of it while ffmpeg was backed up
    // (Dec 19 2026). Now the capture never waits; the writer thread catches up.
    Stream output = Console.OpenStandardOutput();
    Thread writer = new Thread(delegate() { Write(output); });
    writer.IsBackground = true;
    writer.Start();
    Stopwatch clock = Stopwatch.StartNew();
    long captured = 0;
    int ticks = 0;
    try {
      while (!writeFailed) {
        Thread.Sleep(10);
        uint packet;
        while (capture.GetNextPacketSize(out packet) >= 0 && packet > 0) {
          IntPtr data;
          uint frames, flags;
          ulong devicePosition, qpcPosition;
          if (capture.GetBuffer(out data, out frames, out flags, out devicePosition, out qpcPosition) < 0) break;
          byte[] chunk = new byte[(int)frames * FRAME_BYTES];
          if ((flags & 2) == 0) Marshal.Copy(data, chunk, 0, chunk.Length); // else AUDCLNT_BUFFERFLAGS_SILENT
          capture.ReleaseBuffer(frames);
          Enqueue(chunk);
          captured += frames;
        }
        // The game makes no sound for a while: silence, so the sound keeps up with the video.
        long behind = (long)(clock.Elapsed.TotalSeconds * RATE) - captured - RATE / 20;
        if (behind > 0) {
          long frames = Math.Min(behind, RATE);
          Enqueue(new byte[frames * FRAME_BYTES]);
          captured += frames;
        }
        if (++ticks % 100 == 0 && (!Alive(gamePid) || !Alive(parentPid))) break;
      }
    } finally {
      try { client.Stop(); } catch { }
      Enqueue(new byte[0]);
      writer.Join(2000);
    }
  }

  // Sound waiting for the writer thread. Past MAX_QUEUED (nothing has read for 30 s) the
  // oldest goes, so a stuck reader can't fill memory.
  static readonly Queue<byte[]> queued = new Queue<byte[]>();
  static long queuedBytes;
  static volatile bool writeFailed;
  const long MAX_QUEUED = RATE * FRAME_BYTES * 30L;

  static void Enqueue(byte[] chunk) {
    lock (queued) {
      queued.Enqueue(chunk);
      queuedBytes += chunk.Length;
      while (queuedBytes > MAX_QUEUED && queued.Count > 1) queuedBytes -= queued.Dequeue().Length;
      Monitor.Pulse(queued);
    }
  }

  /** Writes the queued sound to stdout until the empty chunk that ends it. */
  static void Write(Stream output) {
    try {
      while (true) {
        byte[] chunk;
        bool more;
        lock (queued) {
          while (queued.Count == 0) Monitor.Wait(queued);
          chunk = queued.Dequeue();
          queuedBytes -= chunk.Length;
          more = queued.Count > 0;
        }
        if (chunk.Length == 0) break;
        output.Write(chunk, 0, chunk.Length);
        if (!more) output.Flush();
      }
    } catch (Exception) {
      // ffmpeg closed the pipe: the part is over.
      writeFailed = true;
    }
  }
}
'@

[Poe2pcGameAudio]::Run($GamePid, $ParentPid)
