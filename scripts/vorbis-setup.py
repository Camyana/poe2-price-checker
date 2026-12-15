# Generates the Vorbis setup header libvorbisenc produces for (quality, channels, rate),
# which FMOD strips from its banks. Our own ctypes glue around the system libvorbis.
import ctypes, ctypes.util, sys, base64, json
vorbis = ctypes.CDLL(ctypes.util.find_library('vorbis'))
enc = ctypes.CDLL(ctypes.util.find_library('vorbisenc'))
class Info(ctypes.Structure):
    _fields_ = [('version', ctypes.c_int), ('channels', ctypes.c_int), ('rate', ctypes.c_long), ('bu', ctypes.c_long), ('bn', ctypes.c_long), ('bl', ctypes.c_long), ('bw', ctypes.c_long), ('cs', ctypes.c_void_p)]
class Comment(ctypes.Structure):
    _fields_ = [('uc', ctypes.c_void_p), ('cl', ctypes.c_void_p), ('n', ctypes.c_int), ('vendor', ctypes.c_char_p)]
class Packet(ctypes.Structure):
    _fields_ = [('packet', ctypes.POINTER(ctypes.c_ubyte)), ('bytes', ctypes.c_long), ('bos', ctypes.c_long), ('eos', ctypes.c_long), ('granulepos', ctypes.c_longlong), ('packetno', ctypes.c_longlong)]
quality, channels, rate = map(int, sys.argv[1:4])
q = -0.1 + (1.1) * ((quality - 1) / 99)
info = Info(); vorbis.vorbis_info_init(ctypes.byref(info))
com = Comment(); vorbis.vorbis_comment_init(ctypes.byref(com))
dsp = ctypes.create_string_buffer(4096)
assert enc.vorbis_encode_setup_vbr(ctypes.byref(info), channels, ctypes.c_long(rate), ctypes.c_float(q)) == 0
one = ctypes.c_int(1)
enc.vorbis_encode_ctl(ctypes.byref(info), 0x41, ctypes.byref(one))
assert enc.vorbis_encode_setup_init(ctypes.byref(info)) == 0
vorbis.vorbis_analysis_init(dsp, ctypes.byref(info))
idh, ch, sh = Packet(), Packet(), Packet()
assert vorbis.vorbis_analysis_headerout(dsp, ctypes.byref(com), ctypes.byref(idh), ctypes.byref(ch), ctypes.byref(sh)) == 0
setup = bytes(sh.packet[:sh.bytes])
bs = [vorbis.vorbis_info_blocksize(ctypes.byref(info), i) for i in (0, 1)]
# Which blocksize each first byte of an audio packet selects (bit 0 = packet type, then mode bits).
pk = Packet(); buf = (ctypes.c_ubyte * 1)()
pk.packet = buf; pk.bytes = 1
sizes = []
for b in range(0, 256, 2):
    buf[0] = b
    sizes.append(vorbis.vorbis_packet_blocksize(ctypes.byref(info), ctypes.byref(pk)))
print(json.dumps({'blocksizes': bs, 'firstByteSizes': sizes[:16], 'distinct': sorted(set(sizes)), 'setup': base64.b64encode(setup).decode(), 'setupLen': len(setup)}))
