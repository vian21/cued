/**
 * Ableton Live Set export: the XML of an `.als` file (Live gzips it) with one
 * audio track per stem, each holding one unwarped clip of its WAV from bar 1,
 * the Set's output Tempo Map as tempo and time signature automation on the
 * Main track, and a locator at each Song and marked Section (markers.ts).
 *
 * Timing comes only from the Set projection. Live counts time in quarter notes
 * and its tempo is in quarter notes per minute, between 20 and 999. A segment
 * whose tempo falls outside that (a long or very short Gap in seconds, a slow
 * tempo counted in sixteenths) is written with its note value halved or
 * doubled, and the tempo with it: 3/16 at 60 becomes 3/8 at 30, and a 4/4 Gap
 * of 30 s becomes 4/1 at 32. Every bar then lasts exactly as long as in Cued,
 * so the stems, the grid, and the locators stay together.
 *
 * The clips are not warped, so they play at their own speed whatever the
 * tempo; their warp markers still follow the Tempo Map, so turning Warp on
 * keeps them in time. Each clip points at its WAV by a path relative to the
 * `.als` (RelativePathType 1), so the files work wherever the zip is unpacked.
 *
 * The element layout follows the sets written by als-generator
 * (https://github.com/daitomanabe/als-generator, MIT, notice at the end of
 * this file), which open in Live 12.4. The document says it is a Live 12.3
 * Set, which Live 12 and 13 open.
 */
import type { SetDoc, TrackKind } from '../domain/set';
import type { SetProjection } from '../domain/setProjection';
import { type TempoMap, type TempoSegment, beatToSec, beatUnitOf, secToBeat } from '../domain/tempo';
import { exportMarkers } from './markers';
import { safeFileName } from './fileNames';

export interface AlsStem {
  /** Track name. */
  name: string;
  kind: TrackKind;
  /** The WAV next to the `.als`, e.g. "01 Audio.wav". */
  fileName: string;
  frames: number;
  sampleRate: number;
  /** Bytes of the WAV file. */
  fileSize: number;
  /** Live's fader as a linear gain (1 is 0 dB), and pan from -1 to 1. */
  volume: number;
  pan: number;
}

export const MIN_LIVE_BPM = 20;
export const MAX_LIVE_BPM = 999;
const DENOMINATORS = [1, 2, 4, 8, 16] as const;
/** Live's lowest fader level (-70 dB) and highest (+6 dB). */
const MIN_VOLUME = 0.0003162277571;
const MAX_VOLUME = 1.99526238;
/** Time of the value an automation envelope starts with, before the Arrangement. */
const BEFORE_START = -63072000;
const SCENES = 8;
const COLORS: Record<TrackKind, number> = { audio: 9, metronome: 1, guide: 11, drone: 5 };

/** A tempo segment on Live's clock. */
export interface LiveSegment {
  /** Output beat (counted in the segment's beat unit) where it starts. */
  beat: number;
  /** Live beat (quarter note) where it starts. */
  liveBeat: number;
  /** Live beats per output beat. */
  scale: number;
  /** Quarter notes per minute, within Live's range. */
  bpm: number;
  numerator: number;
  denominator: number;
}

/** The bar of `seg` as a Live time signature with its note value scaled by 2^shift, or null when Live cannot show it. */
function scaledMeter(seg: TempoSegment, shift: number): { numerator: number; denominator: number } | null {
  let numerator = seg.beatsPerBar;
  let denominator = beatUnitOf(seg);
  // A short bar of a fractional length (a pickup cut mid-beat) is written in a finer note value, e.g. 1.5/4 as 3/8.
  while (!Number.isInteger(numerator) && denominator < 16) {
    numerator *= 2;
    denominator *= 2;
  }
  numerator = Math.max(1, Math.round(numerator));
  for (let i = 0; i < shift; i++) {
    if (denominator > 1) denominator /= 2;
    else numerator *= 2;
  }
  for (let i = 0; i < -shift; i++) {
    if (denominator < 16) denominator *= 2;
    else if (numerator % 2 === 0) numerator /= 2;
    else return null;
  }
  return numerator <= 99 && (DENOMINATORS as readonly number[]).includes(denominator) ? { numerator, denominator } : null;
}

/** Quarter-note bpm, meter, and Live beats per output beat for one segment. */
function liveMeter(seg: TempoSegment): Omit<LiveSegment, 'beat' | 'liveBeat'> {
  const quarters = 4 / beatUnitOf(seg);
  const quarterBpm = seg.bpm * quarters;
  for (const shift of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]) {
    const bpm = quarterBpm * 2 ** shift;
    const meter = bpm >= MIN_LIVE_BPM && bpm <= MAX_LIVE_BPM ? scaledMeter(seg, shift) : null;
    if (meter) return { ...meter, bpm, scale: quarters * 2 ** shift };
  }
  // Out of reach (not met by any Set Cued can make): the nearest tempo Live has.
  const meter = scaledMeter(seg, 0) ?? { numerator: Math.min(99, Math.max(1, Math.round(seg.beatsPerBar))), denominator: 4 };
  return { ...meter, bpm: Math.min(MAX_LIVE_BPM, Math.max(MIN_LIVE_BPM, quarterBpm)), scale: quarters };
}

/** The output Tempo Map on Live's clock: Live beat 0 is output beat 0, bar 1. */
export function liveSegments(tempo: TempoMap): LiveSegment[] {
  const out: LiveSegment[] = [];
  for (const seg of tempo.segments) {
    const prev = out[out.length - 1];
    const liveBeat = prev ? prev.liveBeat + (seg.startBeat - prev.beat) * prev.scale : 0;
    out.push({ beat: seg.startBeat, liveBeat, ...liveMeter(seg) });
  }
  return out;
}

/** The Live beat at an output beat. */
export function liveBeatAt(segments: readonly LiveSegment[], beat: number): number {
  let seg = segments[0]!;
  for (const s of segments) if (s.beat <= beat) seg = s;
  return seg.liveBeat + (beat - seg.beat) * seg.scale;
}

/** Live's time signature code: numerator - 1 + 99 × the denominator's index in 1, 2, 4, 8, 16 (4/4 is 201). */
export function timeSignatureCode(numerator: number, denominator: number): number {
  return numerator - 1 + 99 * (DENOMINATORS as readonly number[]).indexOf(denominator);
}

/** File name inside the zip, e.g. "Sunday.als". */
export const alsFileName = (title: string): string => `${safeFileName(title, 'Untitled Set')}.als`;

/** The Set as a Live Set's XML, with one track per stem (in order). */
export function writeAls(set: SetDoc, sp: SetProjection, stems: readonly AlsStem[]): string {
  const segments = liveSegments(sp.tempo);
  const ids = new Ids(8 + stems.length);
  const tracks = stems.map((stem, i) => audioTrack(8 + i, stem, clip(stem, sp.tempo, segments), ids)).join('');
  const main = mainTrack(segments, ids);
  const prehear = preHearTrack(ids);
  const locators = exportMarkers(set, sp)
    .map(
      (m, i) =>
        `<Locator Id="${i}"><LomId Value="0"/><Time Value="${num(liveBeatAt(segments, m.beat))}"/><Name Value="${esc(m.name)}"/><Annotation Value=""/><IsSongStart Value="false"/></Locator>`,
    )
    .join('');
  const body =
    `<Tracks>${tracks}</Tracks>${main}${prehear}<SendsPre/>${scenes(segments[0]!.bpm)}` +
    footer(Math.max(4, liveBeatAt(segments, sp.totalBeats)), `<Locators><Locators>${locators}</Locators></Locators>`);
  // Live refuses a Set whose NextPointeeId is not above every Id in it.
  const next = Math.max(ids.peek(), ...[...body.matchAll(/\b(?:Id|PointeeId Value)="(\d+)"/g)].map((m) => Number(m[1]) + 1));
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Ableton MajorVersion="5" MinorVersion="12.0_12300" SchemaChangeCount="1" Creator="Cued" Revision="">` +
    `<LiveSet><NextPointeeId Value="${next}"/><OverwriteProtectionNumber Value="3075"/><LomId Value="0"/><LomIdView Value="0"/>` +
    `${body}</LiveSet></Ableton>\n`
  );
}

/** One counter for every Id, so the Pointee namespace (Pointee, AutomationTarget, ModulationTarget) never repeats. */
class Ids {
  constructor(private next: number) {}
  take(): number {
    return this.next++;
  }
  peek(): number {
    return this.next;
  }
}

/** A number as Live writes it: up to 12 significant digits, never in exponent form. */
function num(x: number): string {
  const r = Number(x.toPrecision(12));
  return Math.abs(r) < 1e-6 ? '0' : String(r);
}

function esc(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- Clips ---------------------------------------------------------------------

/** The stem from bar 1, not warped. An unwarped clip's loop and markers are in seconds; its start and end in beats. */
function clip(stem: AlsStem, tempo: TempoMap, segments: readonly LiveSegment[]): string {
  const sec = stem.frames / stem.sampleRate;
  const end = liveBeatAt(segments, secToBeat(tempo, sec));
  const first = segments[0]!;
  const last = segments.filter((s) => beatToSec(tempo, s.beat) < sec).pop() ?? first;
  // A marker at each tempo change inside the clip, then the end, then Live's anchor 1/32 beat after it.
  const warp: Array<[number, number]> = segments.filter((s) => beatToSec(tempo, s.beat) < sec).map((s) => [beatToSec(tempo, s.beat), s.liveBeat]);
  warp.push([sec, end], [sec + (1 / 32) * (60 / last.bpm), end + 1 / 32]);
  const markers = warp.map(([s, b], i) => `<WarpMarker Id="${i}" SecTime="${num(s)}" BeatTime="${num(b)}"/>`).join('');
  return (
    `<AudioClip Id="0" Time="0"><LomId Value="0"/><LomIdView Value="0"/>` +
    `<CurrentStart Value="0"/><CurrentEnd Value="${num(end)}"/>` +
    `<Loop><LoopStart Value="0"/><LoopEnd Value="${num(sec)}"/><StartRelative Value="0"/><LoopOn Value="false"/>` +
    `<OutMarker Value="${num(sec)}"/><HiddenLoopStart Value="0"/><HiddenLoopEnd Value="${num(sec)}"/></Loop>` +
    `<Name Value="${esc(stem.name)}"/><Annotation Value=""/><Color Value="${COLORS[stem.kind]}"/><LaunchMode Value="0"/><LaunchQuantisation Value="0"/>` +
    `<TimeSignature><TimeSignatures><RemoteableTimeSignature Id="0"><Numerator Value="${first.numerator}"/><Denominator Value="${first.denominator}"/><Time Value="0"/>` +
    `</RemoteableTimeSignature></TimeSignatures></TimeSignature>` +
    `<Envelopes><Envelopes/></Envelopes>` +
    `<ScrollerTimePreserver><LeftTime Value="0"/><RightTime Value="${num(end)}"/></ScrollerTimePreserver>` +
    `<TimeSelection><AnchorTime Value="0"/><OtherTime Value="0"/></TimeSelection><Legato Value="false"/><Ram Value="false"/>` +
    `<GrooveSettings><GrooveId Value="-1"/></GrooveSettings><Disabled Value="false"/><VelocityAmount Value="0"/>` +
    `<FollowAction><FollowTime Value="4"/><IsLinked Value="true"/><LoopIterations Value="1"/><FollowActionA Value="4"/><FollowActionB Value="0"/>` +
    `<FollowChanceA Value="100"/><FollowChanceB Value="0"/><JumpIndexA Value="1"/><JumpIndexB Value="1"/><FollowActionEnabled Value="false"/></FollowAction>` +
    `<Grid><FixedNumerator Value="1"/><FixedDenominator Value="16"/><GridIntervalPixel Value="20"/><Ntoles Value="2"/><SnapToGrid Value="true"/><Fixed Value="false"/></Grid>` +
    `<FreezeStart Value="0"/><FreezeEnd Value="0"/><IsWarped Value="false"/><TakeId Value="-1"/><IsInKey Value="true"/>` +
    `<ScaleInformation><Root Value="0"/><Name Value="0"/></ScaleInformation>` +
    `<SampleRef><FileRef><RelativePathType Value="1"/><RelativePath Value="${esc(stem.fileName)}"/><Path Value=""/><Type Value="2"/>` +
    `<LivePackName Value=""/><LivePackId Value=""/><OriginalFileSize Value="${stem.fileSize}"/><OriginalCrc Value="0"/><SourceHint Value=""/></FileRef>` +
    `<LastModDate Value="0"/><SourceContext/><SampleUsageHint Value="0"/><DefaultDuration Value="${stem.frames}"/>` +
    `<DefaultSampleRate Value="${stem.sampleRate}"/><SamplesToAutoWarp Value="0"/></SampleRef>` +
    `<Onsets><UserOnsets/><HasUserOnsets Value="false"/></Onsets><WarpMode Value="0"/>` +
    `<GranularityTones Value="30"/><GranularityTexture Value="65"/><FluctuationTexture Value="25"/><TransientResolution Value="6"/>` +
    `<TransientLoopMode Value="2"/><TransientEnvelope Value="100"/><ComplexProFormants Value="100"/><ComplexProEnvelope Value="128"/>` +
    `<Sync Value="true"/><HiQ Value="true"/><Fade Value="true"/>` +
    `<Fades><FadeInLength Value="0"/><FadeOutLength Value="0"/><ClipFadesAreInitialized Value="true"/><CrossfadeInState Value="0"/>` +
    `<FadeInCurveSkew Value="0"/><FadeInCurveSlope Value="0"/><FadeOutCurveSkew Value="0"/><FadeOutCurveSlope Value="0"/>` +
    `<IsDefaultFadeIn Value="false"/><IsDefaultFadeOut Value="false"/></Fades>` +
    `<PitchCoarse Value="0"/><PitchFine Value="0"/><SampleVolume Value="1"/>` +
    `<WarpMarkers>${markers}</WarpMarkers>` +
    `<SavedWarpMarkersForStretched/><MarkersGenerated Value="false"/><IsSongTempoLeader Value="false"/></AudioClip>`
  );
}

// ---- Tracks --------------------------------------------------------------------

const MPE = '<MpeSettings><ZoneType Value="0"/><FirstNoteChannel Value="1"/><LastNoteChannel Value="15"/></MpeSettings><MpePitchBendUsesTuning Value="true"/>';

const routing = (audioIn: string, inChannels: string, audioOut: string, outName: string, outChannels: string) =>
  `<AudioInputRouting><Target Value="${audioIn}"/><UpperDisplayString Value="Ext. In"/><LowerDisplayString Value="${inChannels}"/>${MPE}</AudioInputRouting>` +
  `<MidiInputRouting><Target Value="MidiIn/External.All/-1"/><UpperDisplayString Value="Ext: All Ins"/><LowerDisplayString Value=""/>${MPE}</MidiInputRouting>` +
  `<AudioOutputRouting><Target Value="${audioOut}"/><UpperDisplayString Value="${outName}"/><LowerDisplayString Value="${outChannels}"/>${MPE}</AudioOutputRouting>` +
  `<MidiOutputRouting><Target Value="MidiOut/None"/><UpperDisplayString Value="None"/><LowerDisplayString Value=""/>${MPE}</MidiOutputRouting>`;

const trackRouting = () => routing('AudioIn/External/M0', '1', 'AudioOut/Main', 'Master', '');
const mainRouting = () => routing('AudioIn/External/S0', '1/2', 'AudioOut/External/S0', 'Ext. Out', '1/2');

const automationTarget = (tag: string, ids: Ids) => `<${tag} Id="${ids.take()}"><LockEnvelope Value="0"/></${tag}>`;

const onOff = (tag: string, ids: Ids) =>
  `<${tag}><LomId Value="0"/><Manual Value="true"/>${automationTarget('AutomationTarget', ids)}` +
  `<MidiCCOnOffThresholds><Min Value="64"/><Max Value="127"/></MidiCCOnOffThresholds></${tag}>`;

function param(name: string, value: string, min: string, max: string, ids: Ids): string {
  return (
    `<${name}><LomId Value="0"/><Manual Value="${value}"/><MidiControllerRange><Min Value="${min}"/><Max Value="${max}"/></MidiControllerRange>` +
    `${automationTarget('AutomationTarget', ids)}${automationTarget('ModulationTarget', ids)}</${name}>`
  );
}

const automationLanes = (device: number, envelope: number, height: number) =>
  `<AutomationLanes><AutomationLanes><AutomationLane Id="0"><SelectedDevice Value="${device}"/><SelectedEnvelope Value="${envelope}"/>` +
  `<IsContentSelectedInDocument Value="false"/><LaneHeight Value="${height}"/></AutomationLane></AutomationLanes>` +
  `<AreAdditionalAutomationLanesFolded Value="false"/></AutomationLanes>`;

const envelopeChooser = (device: number, envelope: number) =>
  `<ClipEnvelopeChooserViewState><SelectedDevice Value="${device}"/><SelectedEnvelope Value="${envelope}"/><PreferModulationVisible Value="false"/></ClipEnvelopeChooserViewState>`;

/** The device fields that start a Mixer or a sequencer. */
const deviceHeader = (ids: Ids, timeable = 0) =>
  `<LomId Value="0"/><LomIdView Value="0"/><IsExpanded Value="true"/><BreakoutIsExpanded Value="false"/>${onOff('On', ids)}` +
  `<ModulationSourceCount Value="0"/><ParametersListWrapper LomId="0"/><Pointee Id="${ids.take()}"/>` +
  `<LastSelectedTimeableIndex Value="${timeable}"/><LastSelectedClipEnvelopeIndex Value="0"/><LastPresetRef><Value/></LastPresetRef>` +
  `<LockedScripts/><IsFolded Value="false"/><ShouldShowPresetName Value="false"/><UserName Value=""/><Annotation Value=""/>` +
  `<SourceContext><Value/></SourceContext><MpePitchBendUsesTuning Value="true"/><ViewData Value="{}"/>`;

/** The Mixer up to the fields only the Main track has. */
function mixer(ids: Ids, volume: number, pan: number, width: number, timeable = 0): string {
  return (
    `<Mixer>${deviceHeader(ids, timeable)}<Sends/>${onOff('Speaker', ids)}<SoloSink Value="false"/><PanMode Value="0"/>` +
    param('Pan', num(pan), '-1', '1', ids) +
    param('SplitStereoPanL', '-1', '-1', '1', ids) +
    param('SplitStereoPanR', '1', '-1', '1', ids) +
    param('Volume', num(volume), String(MIN_VOLUME), String(MAX_VOLUME), ids) +
    `<ViewStateSessionTrackWidth Value="${width}"/>` +
    `<CrossFadeState><LomId Value="0"/><Manual Value="1"/>${automationTarget('AutomationTarget', ids)}` +
    `<MidiControllerRange><Min Value="0"/><Max Value="2"/></MidiControllerRange></CrossFadeState><SendsListWrapper LomId="0"/>`
  );
}

const clipSlots = (n: number) =>
  Array.from({ length: n }, (_, i) => `<ClipSlot Id="${i}"><LomId Value="0"/><ClipSlot><Value/></ClipSlot><HasStop Value="true"/><NeedRefreeze Value="true"/></ClipSlot>`).join('');

const MODULATION_TARGETS = ['Volume', 'Transposition', 'TransientEnvelope', 'GrainSize', 'Flux', 'SampleOffset', 'ComplexProFormants', 'ComplexProEnvelope'];

/** A sequencer's clip slots, Arrangement clips, and modulation targets. */
const sequencer = (ids: Ids, monitoring: number, clips: string) =>
  `${deviceHeader(ids)}<ClipSlotList>${clipSlots(SCENES)}</ClipSlotList><MonitoringEnum Value="${monitoring}"/>` +
  `<KeepRecordMonitoringLatency Value="true"/><Sample><ArrangerAutomation><Events>${clips}</Events><AutomationTransformViewState>` +
  `<IsTransformPending Value="false"/><TimeAndValueTransforms/></AutomationTransformViewState></ArrangerAutomation></Sample>` +
  MODULATION_TARGETS.map((n) => automationTarget(`${n}ModulationTarget`, ids)).join('') +
  `<PitchViewScrollPosition Value="-1073741824"/><SampleOffsetModulationScrollPosition Value="-1073741824"/>` +
  `<Recorder><IsArmed Value="false"/><TakeCounter Value="1"/></Recorder>`;

/** The fields every track starts with, up to its DeviceChain. */
const trackHeader = (name: string, userName: string, color: number, envelopes: string, unfolded: boolean) =>
  `<LomId Value="0"/><LomIdView Value="0"/><IsContentSelectedInDocument Value="false"/><PreferredContentViewMode Value="0"/>` +
  `<TrackDelay><Value Value="0"/><IsValueSampleBased Value="false"/></TrackDelay>` +
  `<Name><EffectiveName Value="${esc(name)}"/><UserName Value="${esc(userName)}"/><Annotation Value=""/><MemorizedFirstClipName Value=""/></Name>` +
  `<Color Value="${color}"/><AutomationEnvelopes><Envelopes>${envelopes}</Envelopes></AutomationEnvelopes><TrackGroupId Value="-1"/><TrackUnfolded Value="${unfolded}"/>` +
  `<DevicesListWrapper LomId="0"/><ClipSlotsListWrapper LomId="0"/><ArrangementClipsListWrapper LomId="0"/><TakeLanesListWrapper LomId="0"/>` +
  `<ViewData Value="{}"/><TakeLanes><TakeLanes/><AreTakeLanesFolded Value="true"/></TakeLanes><LinkedTrackGroupId Value="-1"/>`;

function audioTrack(id: number, stem: AlsStem, clipXml: string, ids: Ids): string {
  const volume = Math.min(MAX_VOLUME, Math.max(MIN_VOLUME, stem.volume));
  const pan = Math.min(1, Math.max(-1, stem.pan));
  return (
    `<AudioTrack Id="${id}" SelectedToolPanel="3" SelectedTransformationName="" SelectedGeneratorName="">` +
    trackHeader(stem.name, stem.name, COLORS[stem.kind], '', true) +
    `<SavedPlayingSlot Value="-1"/><SavedPlayingOffset Value="0"/><Freeze Value="false"/><NeedArrangerRefreeze Value="true"/><PostProcessFreezeClips Value="0"/>` +
    `<DeviceChain>${automationLanes(1, 0, 68)}${envelopeChooser(1, 2)}${trackRouting()}${mixer(ids, volume, pan, 93)}</Mixer>` +
    `<MainSequencer>${sequencer(ids, 2, clipXml)}</MainSequencer>` +
    `<FreezeSequencer>${sequencer(ids, 1, '')}</FreezeSequencer>` +
    `<DeviceChain><Devices/><SignalModulations/></DeviceChain></DeviceChain><IsTuned Value="true"/></AudioTrack>`
  );
}

const automation = (events: string) =>
  `<Automation><Events>${events}</Events><AutomationTransformViewState><IsTransformPending Value="false"/><TimeAndValueTransforms/></AutomationTransformViewState></Automation>`;

/** The Main track, with the Tempo Map as tempo and time signature automation. */
function mainTrack(segments: readonly LiveSegment[], ids: Ids): string {
  const first = segments[0]!;
  const tempoTarget = ids.take();
  const meterTarget = ids.take();
  const code = (s: LiveSegment) => timeSignatureCode(s.numerator, s.denominator);

  // A tempo change is a step: the old tempo and the new one at the same beat.
  const tempoEvents: Array<[number, number]> = [[BEFORE_START, first.bpm]];
  const meterEvents: Array<[number, number]> = [[BEFORE_START, code(first)]];
  for (let i = 1; i < segments.length; i++) {
    const [prev, seg] = [segments[i - 1]!, segments[i]!];
    if (seg.bpm !== prev.bpm) tempoEvents.push([seg.liveBeat, prev.bpm], [seg.liveBeat, seg.bpm]);
    if (code(seg) !== code(prev)) meterEvents.push([seg.liveBeat, code(seg)]);
  }
  const floats = tempoEvents.map(([t, v], i) => `<FloatEvent Id="${i}" Time="${num(t)}" Value="${num(v)}"/>`).join('');
  const enums = meterEvents.map(([t, v], i) => `<EnumEvent Id="${i}" Time="${num(t)}" Value="${v}"/>`).join('');
  const envelopes =
    `<AutomationEnvelope Id="0"><EnvelopeTarget><PointeeId Value="${meterTarget}"/></EnvelopeTarget>${automation(enums)}</AutomationEnvelope>` +
    `<AutomationEnvelope Id="1"><EnvelopeTarget><PointeeId Value="${tempoTarget}"/></EnvelopeTarget>${automation(floats)}</AutomationEnvelope>`;
  const bpms = segments.map((s) => s.bpm);
  const viewBottom = Math.min(60, Math.floor(Math.min(...bpms)));
  const viewTop = Math.max(200, Math.ceil(Math.max(...bpms)));

  return (
    `<MainTrack SelectedToolPanel="7" SelectedTransformationName="" SelectedGeneratorName="">` +
    trackHeader('Main', '', 6, envelopes, false) +
    `<DeviceChain>${automationLanes(1, 4, 85)}${envelopeChooser(0, 0)}${mainRouting()}${mixer(ids, 1, 0, 103, 4)}` +
    `<Tempo><LomId Value="0"/><Manual Value="${num(first.bpm)}"/><MidiControllerRange><Min Value="60"/><Max Value="200"/></MidiControllerRange>` +
    `<AutomationTarget Id="${tempoTarget}"><LockEnvelope Value="0"/></AutomationTarget>${automationTarget('ModulationTarget', ids)}</Tempo>` +
    `<TimeSignature><LomId Value="0"/><Manual Value="${code(first)}"/><AutomationTarget Id="${meterTarget}"><LockEnvelope Value="0"/></AutomationTarget>` +
    `<MidiControllerRange><Min Value="0"/><Max Value="494"/></MidiControllerRange></TimeSignature>` +
    param('GlobalGrooveAmount', '0', '0', '131.25', ids) +
    param('CrossFade', '0', '-1', '1', ids) +
    `<TempoAutomationViewBottom Value="${viewBottom}"/><TempoAutomationViewTop Value="${viewTop}"/></Mixer>` +
    `<FreezeSequencer><AudioSequencer Id="0">${sequencer(ids, 1, '')}</AudioSequencer></FreezeSequencer>` +
    `<DeviceChain><Devices/><SignalModulations/></DeviceChain></DeviceChain></MainTrack>`
  );
}

function preHearTrack(ids: Ids): string {
  return (
    `<PreHearTrack SelectedToolPanel="7" SelectedTransformationName="" SelectedGeneratorName="">` +
    trackHeader('0-Main', '', -1, '', false) +
    `<DeviceChain>${automationLanes(0, 0, 85)}${envelopeChooser(0, 0)}${mainRouting()}${mixer(ids, 0.5012149811, 0, 74)}</Mixer>` +
    `<DeviceChain><Devices/><SignalModulations/></DeviceChain></DeviceChain></PreHearTrack>`
  );
}

const scenes = (bpm: number) =>
  '<Scenes>' +
  Array.from(
    { length: SCENES },
    (_, i) =>
      `<Scene Id="${i}"><FollowAction><FollowTime Value="4"/><IsLinked Value="true"/><LoopIterations Value="1"/><FollowActionA Value="4"/>` +
      `<FollowActionB Value="0"/><FollowChanceA Value="100"/><FollowChanceB Value="0"/><JumpIndexA Value="0"/><JumpIndexB Value="0"/>` +
      `<FollowActionEnabled Value="false"/></FollowAction><Name Value=""/><Annotation Value=""/><Color Value="-1"/><Tempo Value="${num(bpm)}"/>` +
      `<IsTempoEnabled Value="false"/><TimeSignatureId Value="201"/><IsTimeSignatureEnabled Value="false"/><LomId Value="0"/><ClipSlotsListWrapper LomId="0"/></Scene>`,
  ).join('') +
  '</Scenes>';

/** Transport, view settings, the locators, and the empty groove pool. */
const footer = (loopLength: number, locators: string) =>
  `<Transport><PhaseNudgeTempo Value="10"/><LoopOn Value="false"/><LoopStart Value="0"/><LoopLength Value="${num(loopLength)}"/><LoopIsSongStart Value="false"/>` +
  `<CurrentTime Value="0"/><PunchIn Value="false"/><PunchOut Value="false"/><MetronomeTickDuration Value="0"/><DrawMode Value="false"/></Transport>` +
  `<SessionScrollPos X="0" Y="0"/><SelectedBreakpointValue Value="0"/><SignalModulations/><GlobalQuantisation Value="4"/><AutoQuantisation Value="0"/>` +
  `<Grid><FixedNumerator Value="1"/><FixedDenominator Value="16"/><GridIntervalPixel Value="20"/><Ntoles Value="2"/><SnapToGrid Value="true"/><Fixed Value="false"/></Grid>` +
  `<ScaleInformation><Root Value="0"/><Name Value="0"/></ScaleInformation><InKey Value="false"/><SmpteFormat Value="0"/>` +
  `<TimeSelection><AnchorTime Value="0"/><OtherTime Value="0"/></TimeSelection>` +
  `<SequencerNavigator><BeatTimeHelper><CurrentZoom Value="0.25"/></BeatTimeHelper><ScrollerPos X="0" Y="0"/><ClientSize X="828" Y="227"/></SequencerNavigator>` +
  `<IsContentSplitterOpen Value="true"/><IsExpressionSplitterOpen Value="true"/>` +
  `<ExpressionLanes><MidiEditorLaneModel Id="0"><Type Value="5"/><Size Value="41"/><IsMinimized Value="true"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="1"><Type Value="0"/><Size Value="41"/><IsMinimized Value="false"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="2"><Type Value="1"/><Size Value="41"/><IsMinimized Value="false"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="3"><Type Value="2"/><Size Value="41"/><IsMinimized Value="true"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="4"><Type Value="3"/><Size Value="41"/><IsMinimized Value="true"/></MidiEditorLaneModel></ExpressionLanes>` +
  `<ContentLanes><MidiEditorLaneModel Id="0"><Type Value="2"/><Size Value="41"/><IsMinimized Value="false"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="2"><Type Value="3"/><Size Value="25"/><IsMinimized Value="true"/></MidiEditorLaneModel>` +
  `<MidiEditorLaneModel Id="1"><Type Value="4"/><Size Value="25"/><IsMinimized Value="true"/></MidiEditorLaneModel></ContentLanes>` +
  `<ViewStateFxSlotCount Value="4"/><ViewStateSessionMixerVolumeSectionHeight Value="120"/><ViewStateArrangerMixerVolumeSectionHeight Value="120"/>` +
  `<ShouldSceneTempoAndTimeSignatureBeVisible Value="false"/><WaveformVerticalZoomFactor Value="1"/><IsWaveformVerticalZoomActive Value="true"/>` +
  locators +
  `<DetailClipKeyMidis/><TracksListWrapper LomId="0"/><VisibleTracksListWrapper LomId="0"/><ReturnTracksListWrapper LomId="0"/><ScenesListWrapper LomId="0"/>` +
  `<CuePointsListWrapper LomId="0"/><SelectedDocumentViewInMainWindow Value="0"/><Annotation Value=""/><SoloOrPflSavedValue Value="true"/><SoloInPlace Value="true"/>` +
  `<CrossfadeCurve Value="2"/><LatencyCompensation Value="2"/><HighlightedTrackIndex Value="0"/>` +
  `<GroovePool><LomId Value="0"/><Grooves/><DefaultGrooveId Value="-1"/><GroovesListWrapper LomId="0"/></GroovePool>` +
  `<AutomationMode Value="false"/><SnapAutomationToGrid Value="true"/><ArrangementOverdub Value="false"/><ColorSequenceIndex Value="0"/>` +
  `<AutoColorPickerForPlayerAndGroupTracks><NextColorIndex Value="0"/></AutoColorPickerForPlayerAndGroupTracks>` +
  `<AutoColorPickerForReturnAndMainTracks><NextColorIndex Value="0"/></AutoColorPickerForReturnAndMainTracks><ViewData Value="{}"/>` +
  `<ResetNonautomatedMidiControllersOnClipStarts Value="true"/><MidiFoldIn Value="false"/><MidiFoldMode Value="-99"/><MultiClipFocusMode Value="false"/>` +
  `<MultiClipLoopBarHeight Value="0"/><MidiPrelisten Value="false"/><LinkedTrackGroups/><NoteSpellingPreference Value="0"/>` +
  `<AccidentalSpellingPreference Value="3"/><PreferFlatRootNote Value="false"/><UseWarperLegacyHiQMode Value="false"/>` +
  `<VideoWindowRect Top="-2147483648" Left="-2147483648" Bottom="-2147483648" Right="-2147483648"/><ShowVideoWindow Value="true"/><TuningSystems/>` +
  `<TrackHeaderWidth Value="93"/><ViewStateMainWindowClipDetailOpen Value="true"/><ViewStateMainWindowHiddenOtherDocViewTypeClipDetailOpen Value="true"/>` +
  `<ViewStateMainWindowHiddenOtherDocViewTypeDeviceDetailOpen Value="false"/><ViewStateMainWindowDeviceDetailOpen Value="false"/>` +
  `<ViewStateSecondWindowClipDetailOpen Value="false"/><ViewStateSecondWindowDeviceDetailOpen Value="true"/>` +
  `<ViewStates><MixerInArrangement Value="0"/><ArrangerMixerIO Value="1"/><ArrangerMixerSends Value="1"/><ArrangerMixerReturns Value="1"/>` +
  `<ArrangerMixerVolume Value="1"/><ArrangerMixerTrackOptions Value="0"/><ArrangerMixerCrossFade Value="0"/><ArrangerMixerTrackPerformanceImpactMeter Value="0"/>` +
  `<MixerInSession Value="1"/><SessionIO Value="1"/><SessionSends Value="1"/><SessionReturns Value="1"/><SessionVolume Value="1"/><SessionTrackOptions Value="0"/>` +
  `<SessionCrossFade Value="0"/><SessionTrackPerformanceImpactMeter Value="0"/><SessionShowOverView Value="0"/>` +
  `<ArrangerIO Value="1"/><ArrangerReturns Value="1"/><ArrangerVolume Value="1"/><ArrangerTrackOptions Value="0"/><ArrangerShowOverView Value="1"/></ViewStates>`;

/*
 * The element layout above is adapted from als-generator's scripts/build_als.py:
 *
 * MIT License
 *
 * Copyright (c) 2026 Daito Manabe
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
