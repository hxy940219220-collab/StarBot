import type { ExpressionId } from "@norbert_bodziony/bloub";
import {
  bloubAvatarProfile,
  type ZodiacAvatarMeta,
  type ZodiacEyeSpec,
  type ZodiacId,
  zodiacForShape,
} from "@starbot/brand/bloub-avatar";
import { type AvatarMood, avatarMoodIsBusy, avatarMoodPresentation } from "@starbot/brand/bloub-avatar-motion";
import type { AvatarColor, AvatarHue } from "@starbot/contracts/ipc";
import { Image, type ImageSource } from "expo-image";
import { memo, useEffect, useId, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, G, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { uiFeedback } from "@/shared/lib/ui-feedback";

const ZODIAC_BODY_IMAGES: Readonly<Record<ZodiacId, ImageSource>> = {
  aries: require("../../../../assets/zodiac/aries.webp"),
  taurus: require("../../../../assets/zodiac/taurus.webp"),
  gemini: require("../../../../assets/zodiac/gemini.webp"),
  cancer: require("../../../../assets/zodiac/cancer.webp"),
  leo: require("../../../../assets/zodiac/leo.webp"),
  virgo: require("../../../../assets/zodiac/virgo.webp"),
  libra: require("../../../../assets/zodiac/libra.webp"),
  scorpio: require("../../../../assets/zodiac/scorpio.webp"),
  sagittarius: require("../../../../assets/zodiac/sagittarius.webp"),
  capricorn: require("../../../../assets/zodiac/capricorn.webp"),
  aquarius: require("../../../../assets/zodiac/aquarius.webp"),
  pisces: require("../../../../assets/zodiac/pisces.webp"),
};

// Trim the generous transparent margins inside the 512x512 clay WebP frames so
// every character fills ~90% of its slot (matching mainstream companion avatars)
// while scaling the body image and SVG eye overlay in lockstep.
const ZODIAC_VISUAL_SCALE: Readonly<Record<ZodiacId, number>> = {
  aries: 1.32,
  taurus: 1.3,
  gemini: 1.38,
  cancer: 1.26,
  leo: 1.45,
  virgo: 1.44,
  libra: 1.54,
  scorpio: 1.4,
  sagittarius: 1.42,
  capricorn: 1.38,
  aquarius: 1.4,
  pisces: 1.66,
};

interface EyeShapePreset {
  w: number;
  h: number;
  tilt: number;
  arc: "happy" | "asleep" | null;
  blush?: boolean;
}

const DEFAULT_EYE: EyeShapePreset = { w: 0.54, h: 0.96, tilt: 0, arc: null, blush: true };

const EXPRESSION_EYES: Partial<Record<ExpressionId, readonly [EyeShapePreset, EyeShapePreset]>> = {
  neutre: [DEFAULT_EYE, DEFAULT_EYE],
  attentif: [
    { w: 0.62, h: 1.05, tilt: 0, arc: null, blush: true },
    { w: 0.62, h: 1.05, tilt: 0, arc: null, blush: true },
  ],
  surpris: [
    { w: 0.76, h: 0.86, tilt: 0, arc: null },
    { w: 0.76, h: 0.86, tilt: 0, arc: null },
  ],
  excite: [
    { w: 0.7, h: 1.02, tilt: -7, arc: null, blush: true },
    { w: 0.7, h: 1.02, tilt: 7, arc: null, blush: true },
  ],
  heureux: [
    { w: 0.66, h: 0.52, tilt: 0, arc: "happy", blush: true },
    { w: 0.66, h: 0.52, tilt: 0, arc: "happy", blush: true },
  ],
  hilare: [
    { w: 0.72, h: 0.48, tilt: 6, arc: "happy", blush: true },
    { w: 0.72, h: 0.48, tilt: -6, arc: "happy", blush: true },
  ],
  colere: [
    { w: 0.66, h: 0.52, tilt: 20, arc: null },
    { w: 0.66, h: 0.52, tilt: -20, arc: null },
  ],
  triste: [
    { w: 0.54, h: 0.86, tilt: -20, arc: null },
    { w: 0.54, h: 0.86, tilt: 20, arc: null },
  ],
  effraye: [
    { w: 0.74, h: 1.06, tilt: 0, arc: null },
    { w: 0.74, h: 1.06, tilt: 0, arc: null },
  ],
  mefiant: [
    { w: 0.56, h: 0.94, tilt: 0, arc: null },
    { w: 0.6, h: 0.48, tilt: 0, arc: null },
  ],
  confus: [
    { w: 0.52, h: 0.98, tilt: -10, arc: null },
    { w: 0.66, h: 0.54, tilt: 10, arc: null },
  ],
  curieux: [
    { w: 0.62, h: 1.06, tilt: -5, arc: null },
    { w: 0.46, h: 0.76, tilt: -5, arc: null },
  ],
  fier: [
    { w: 0.66, h: 0.5, tilt: 12, arc: "happy", blush: true },
    { w: 0.66, h: 0.5, tilt: -12, arc: "happy", blush: true },
  ],
  timide: [
    { w: 0.48, h: 0.78, tilt: 0, arc: null, blush: true },
    { w: 0.48, h: 0.78, tilt: 0, arc: null, blush: true },
  ],
  blase: [
    { w: 0.64, h: 0.42, tilt: 0, arc: null },
    { w: 0.64, h: 0.42, tilt: 0, arc: null },
  ],
  somnolent: [
    { w: 0.58, h: 0.44, tilt: 0, arc: "asleep" },
    { w: 0.58, h: 0.44, tilt: 0, arc: "asleep" },
  ],
};

function renderEye(eye: ZodiacEyeSpec, preset: EyeShapePreset, eyeGradId: string) {
  const key = `eye-${eye.group}-${eye.x}-${eye.y}`;
  const cx = eye.x * 100;
  const cy = eye.y * 100;
  const unit = eye.scale * 114;
  const w = unit * preset.w;
  const h = unit * preset.h;
  const rot = eye.tilt + preset.tilt;

  if (preset.arc) {
    const span = unit * 0.34;
    const arch = preset.arc === "happy" ? -unit * 0.28 : unit * 0.22;
    const d = `M ${(-span).toFixed(1)} 0 Q 0 ${arch.toFixed(1)} ${span.toFixed(1)} 0`;
    return (
      <G key={key} transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot.toFixed(1)})`}>
        <Path d={d} fill="none" stroke="#221b28" strokeWidth={Math.max(2.6, unit * 0.16)} strokeLinecap="round" />
      </G>
    );
  }

  const rx = w / 2;
  return (
    <G key={key} transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot.toFixed(1)})`}>
      <Rect x={-w / 2} y={-h / 2 + 1.1} width={w} height={h} rx={rx} ry={rx} fill="#231926" opacity={0.22} />
      <Rect x={-w / 2} y={-h / 2} width={w} height={h} rx={rx} ry={rx} fill={`url(#${eyeGradId})`} />
      <Circle cx={-w * 0.16} cy={-h * 0.22} r={Math.max(1.4, w * 0.22)} fill="#fffdf9" opacity={0.96} />
      <Circle cx={w * 0.16} cy={h * 0.2} r={Math.max(0.8, w * 0.11)} fill="#fffdf9" opacity={0.55} />
    </G>
  );
}

function renderCheeks(meta: ZodiacAvatarMeta, cheekGradId: string) {
  return meta.eyes.map((eye) => {
    const unit = eye.scale * 114;
    const side = eye.x < 0 ? -1 : 1;
    const cx = eye.x * 100 + side * unit * 0.45;
    const cy = eye.y * 100 + unit * 0.82;
    return (
      <Ellipse
        key={`cheek-${eye.group}-${eye.x}-${eye.y}`}
        cx={cx}
        cy={cy}
        rx={unit * 0.62}
        ry={unit * 0.36}
        fill={`url(#${cheekGradId})`}
      />
    );
  });
}

export interface ZodiacClayMobileProps {
  seed: string;
  hue?: AvatarHue | null;
  color?: AvatarColor | null;
  size: number;
  mood?: AvatarMood;
  animate?: boolean;
  disconnected?: boolean;
  /** Increment to trigger a Q-elastic "pet / poke" squish, happy eyes, and sparkle burst. */
  pokeTrigger?: number;
}

function seedHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const CELEBRATE_DURATION_MS = 2_100;
const POKE_DURATION_MS = 1_150;
const JELLY_SPRING = { damping: 7.5, stiffness: 260, mass: 0.75, reduceMotion: ReduceMotion.System } as const;

export const ZodiacClayMobile = memo(function ZodiacClayMobile({
  seed,
  size,
  mood = "idle",
  animate = false,
  disconnected = false,
  pokeTrigger = 0,
}: ZodiacClayMobileProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const eyeGradId = `zc-eye-${rawId}`;
  const cheekGradId = `zc-cheek-${rawId}`;

  const { shape, expression } = bloubAvatarProfile(seed, null);
  const meta = zodiacForShape(shape);
  const source = ZODIAC_BODY_IMAGES[meta.id];
  const visualScale = ZODIAC_VISUAL_SCALE[meta.id];
  const busy = avatarMoodIsBusy(mood);
  const asleep = mood === "asleep" || expression === "somnolent";

  // Brief happy celebration state when transitioning busy -> idle or when poked
  const [joyMode, setJoyMode] = useState<"none" | "celebrate" | "poke">("none");
  const prevBusyRef = useRef(busy);
  const prevPokeRef = useRef(pokeTrigger);
  const joyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const breath = useSharedValue(0);
  const sway = useSharedValue(0);
  const blink = useSharedValue(1);
  const pokeSquish = useSharedValue(0);
  const hop = useSharedValue(0);
  const sparkle = useSharedValue(0);
  const thinkWave = useSharedValue(0);
  const sleepFloat = useSharedValue(0);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (joyTimerRef.current) clearTimeout(joyTimerRef.current);
    };
  }, []);

  // 1. Breath + gentle head tilt sway
  useEffect(() => {
    if (!animate || disconnected) {
      cancelAnimation(breath);
      cancelAnimation(sway);
      breath.set(withTiming(0, { duration: 240, reduceMotion: ReduceMotion.System }));
      sway.set(withTiming(0, { duration: 240, reduceMotion: ReduceMotion.System }));
      return;
    }
    const duration = busy ? 680 : asleep ? 2200 : 1450;
    const easing = Easing.inOut(Easing.sin);
    breath.set(
      withSequence(
        withTiming(-1, { duration: duration / 2, easing, reduceMotion: ReduceMotion.System }),
        withRepeat(withTiming(1, { duration, easing, reduceMotion: ReduceMotion.System }), -1, true),
      ),
    );
    const swayDuration = busy ? 920 : 2600;
    sway.set(
      withSequence(
        withTiming(-1, { duration: swayDuration / 2, easing, reduceMotion: ReduceMotion.System }),
        withRepeat(withTiming(1, { duration: swayDuration, easing, reduceMotion: ReduceMotion.System }), -1, true),
      ),
    );
    return () => {
      cancelAnimation(breath);
      cancelAnimation(sway);
    };
  }, [animate, asleep, breath, busy, disconnected, sway]);

  // 2. Natural staggered blinking
  useEffect(() => {
    if (!animate || disconnected || asleep || joyMode !== "none") {
      cancelAnimation(blink);
      blink.set(1);
      return;
    }
    const h = seedHash(seed);
    const firstDelay = 1200 + (h % 2400);
    const intervalMs = 3200 + (h % 1700);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const triggerBlink = () => {
      blink.set(
        withSequence(
          withTiming(0.08, { duration: 72, easing: Easing.in(Easing.quad), reduceMotion: ReduceMotion.System }),
          withTiming(1, { duration: 112, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
        ),
      );
      timer = setTimeout(triggerBlink, intervalMs);
    };
    timer = setTimeout(triggerBlink, firstDelay);
    return () => {
      if (timer) clearTimeout(timer);
      cancelAnimation(blink);
      blink.set(1);
    };
  }, [animate, asleep, blink, disconnected, joyMode, seed]);

  // 3. Thinking 3-dot wave & sleep Zzz float
  useEffect(() => {
    if (busy && animate && !disconnected) {
      thinkWave.set(0);
      thinkWave.set(
        withRepeat(
          withTiming(1, { duration: 960, easing: Easing.linear, reduceMotion: ReduceMotion.System }),
          -1,
          false,
        ),
      );
    } else {
      cancelAnimation(thinkWave);
      thinkWave.set(0);
    }
    return () => cancelAnimation(thinkWave);
  }, [animate, busy, disconnected, thinkWave]);

  useEffect(() => {
    if (asleep && animate && !disconnected) {
      sleepFloat.set(0);
      sleepFloat.set(
        withRepeat(
          withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
          -1,
          true,
        ),
      );
    } else {
      cancelAnimation(sleepFloat);
      sleepFloat.set(0);
    }
    return () => cancelAnimation(sleepFloat);
  }, [animate, asleep, disconnected, sleepFloat]);

  // 4. Task-completed double-hop celebration (busy: true -> false)
  useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (wasBusy && !busy && animate && !disconnected) {
      if (joyTimerRef.current) clearTimeout(joyTimerRef.current);
      setJoyMode("celebrate");
      uiFeedback.celebrate();
      hop.set(
        withSequence(
          withTiming(1, { duration: 150, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
          withSpring(0, JELLY_SPRING),
          withDelay(
            60,
            withSequence(
              withTiming(0.85, { duration: 140, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
              withSpring(0, JELLY_SPRING),
            ),
          ),
        ),
      );
      sparkle.set(0);
      sparkle.set(
        withTiming(1, { duration: 1350, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
      );
      joyTimerRef.current = setTimeout(() => {
        setJoyMode("none");
        joyTimerRef.current = null;
      }, CELEBRATE_DURATION_MS);
    }
  }, [animate, busy, disconnected, hop, sparkle]);

  // 5. Interactive "pet / poke" jelly squish + sparkle burst
  useEffect(() => {
    if (pokeTrigger === prevPokeRef.current) return;
    prevPokeRef.current = pokeTrigger;
    if (pokeTrigger <= 0 || disconnected) return;
    if (joyTimerRef.current) clearTimeout(joyTimerRef.current);
    setJoyMode("poke");
    pokeSquish.set(
      withSequence(
        withTiming(1, { duration: 85, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
        withSpring(0, JELLY_SPRING),
      ),
    );
    hop.set(
      withSequence(
        withTiming(-0.22, { duration: 80, reduceMotion: ReduceMotion.System }),
        withTiming(0.9, { duration: 150, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }),
        withSpring(0, JELLY_SPRING),
      ),
    );
    sparkle.set(0);
    sparkle.set(withTiming(1, { duration: 980, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    joyTimerRef.current = setTimeout(() => {
      setJoyMode("none");
      joyTimerRef.current = null;
    }, POKE_DURATION_MS);
  }, [disconnected, hop, pokeSquish, pokeTrigger, sparkle]);

  const activeExpression: ExpressionId =
    joyMode !== "none" ? "heureux" : (avatarMoodPresentation(mood).expression ?? expression);
  const ASLEEP_PAIR: readonly [EyeShapePreset, EyeShapePreset] = [
    { w: 0.58, h: 0.44, tilt: 0, arc: "asleep" },
    { w: 0.58, h: 0.44, tilt: 0, arc: "asleep" },
  ];
  const pair: readonly [EyeShapePreset, EyeShapePreset] = asleep
    ? ASLEEP_PAIR
    : (EXPRESSION_EYES[activeExpression] ?? [DEFAULT_EYE, DEFAULT_EYE]);
  const showBlush = !asleep && (joyMode !== "none" || Boolean(pair[0].blush));

  const rigStyle = useAnimatedStyle(() => {
    const v = breath.get();
    const s = sway.get();
    const p = pokeSquish.get();
    const h = hop.get();
    const squish = v * (busy ? 0.026 : 0.015) - p * 0.14 + h * 0.055;
    const dy = v * (busy ? -2.8 : 1.5) - h * Math.min(10, size * 0.12) + p * 2.5;
    const deg = s * (busy ? 4.2 : asleep ? 1.4 : 2.3) + p * 3.5;
    return {
      transform: [
        { translateY: dy },
        { rotate: `${deg.toFixed(2)}deg` },
        { scaleX: visualScale * (1 - squish) },
        { scaleY: visualScale * (1 + squish) },
      ],
    };
  });

  const eyeBlinkStyle = useAnimatedStyle(() => {
    const scaleY = blink.get();
    return {
      transform: [{ scaleY }],
    };
  });

  const sleepStyle = useAnimatedStyle(() => {
    const t = sleepFloat.get();
    return {
      opacity: interpolate(t, [0, 0.5, 1], [0.55, 1, 0.72]),
      transform: [{ translateY: interpolate(t, [0, 1], [2, -5]) }],
    };
  });

  const dot1Style = useAnimatedStyle(() => {
    const p = thinkWave.get();
    const y = -Math.max(0, Math.sin(p * Math.PI * 2)) * 3.2;
    return { transform: [{ translateY: y }] };
  });
  const dot2Style = useAnimatedStyle(() => {
    const p = thinkWave.get();
    const y = -Math.max(0, Math.sin((p - 0.22) * Math.PI * 2)) * 3.2;
    return { transform: [{ translateY: y }] };
  });
  const dot3Style = useAnimatedStyle(() => {
    const p = thinkWave.get();
    const y = -Math.max(0, Math.sin((p - 0.44) * Math.PI * 2)) * 3.2;
    return { transform: [{ translateY: y }] };
  });

  const sparkleLeftStyle = useAnimatedStyle(() => {
    const t = sparkle.get();
    return {
      opacity: interpolate(t, [0, 0.16, 0.75, 1], [0, 1, 0.9, 0]),
      transform: [
        { translateX: interpolate(t, [0, 1], [0, -size * 0.22]) },
        { translateY: interpolate(t, [0, 1], [size * 0.04, -size * 0.28]) },
        { scale: interpolate(t, [0, 0.28, 1], [0.4, 1.12, 0.65]) },
      ],
    };
  });
  const sparkleCenterStyle = useAnimatedStyle(() => {
    const t = sparkle.get();
    return {
      opacity: interpolate(t, [0, 0.18, 0.78, 1], [0, 1, 0.95, 0]),
      transform: [
        { translateY: interpolate(t, [0, 1], [size * 0.02, -size * 0.36]) },
        { scale: interpolate(t, [0, 0.3, 1], [0.35, 1.25, 0.7]) },
      ],
    };
  });
  const sparkleRightStyle = useAnimatedStyle(() => {
    const t = sparkle.get();
    return {
      opacity: interpolate(t, [0, 0.2, 0.75, 1], [0, 1, 0.88, 0]),
      transform: [
        { translateX: interpolate(t, [0, 1], [0, size * 0.22]) },
        { translateY: interpolate(t, [0, 1], [size * 0.05, -size * 0.26]) },
        { scale: interpolate(t, [0, 0.28, 1], [0.4, 1.08, 0.6]) },
      ],
    };
  });

  const dotSize = Math.max(3, Math.round(size * 0.075));
  const bubbleW = Math.max(20, Math.round(size * 0.38));
  const bubbleH = Math.max(12, Math.round(size * 0.21));
  const sparkleFontSize = Math.max(10, Math.round(size * 0.19));

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            width: size,
            height: size,
            opacity: disconnected ? 0.55 : 1,
          },
          rigStyle,
        ]}
      >
        <Image
          accessible={false}
          source={source}
          contentFit="contain"
          cachePolicy="memory"
          style={StyleSheet.absoluteFill}
        />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, eyeBlinkStyle]}>
          <Svg width={size} height={size} viewBox="-100 -100 200 200">
            <Defs>
              <RadialGradient id={eyeGradId} cx="36%" cy="28%" r="72%">
                <Stop offset="0%" stopColor="#483b54" />
                <Stop offset="52%" stopColor="#221b28" />
                <Stop offset="100%" stopColor="#140f19" />
              </RadialGradient>
              <RadialGradient id={cheekGradId} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor="#ff6c94" stopOpacity={0.62} />
                <Stop offset="100%" stopColor="#ff6c94" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            {showBlush ? renderCheeks(meta, cheekGradId) : null}
            {meta.eyes.map((eye, idx) => renderEye(eye, pair[idx % 2] ?? DEFAULT_EYE, eyeGradId))}
          </Svg>
        </Animated.View>
        {asleep ? (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, sleepStyle]}>
            <Svg width={size} height={size} viewBox="-100 -100 200 200">
              <G>
                <Path
                  d="M 40 -56 L 52 -56 L 40 -44 L 52 -44"
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <Path
                  d="M 56 -80 L 72 -80 L 56 -64 L 72 -64"
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </G>
            </Svg>
          </Animated.View>
        ) : null}
      </Animated.View>

      {/* Bouncing thinking bubble dots */}
      {busy && !disconnected ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            right: -size * 0.04,
            top: -size * 0.04,
            width: bubbleW,
            height: bubbleH,
            borderRadius: bubbleH / 2,
            backgroundColor: "rgba(255, 253, 249, 0.96)",
            borderWidth: 1,
            borderColor: "rgba(40, 32, 48, 0.14)",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: Math.max(2, Math.round(dotSize * 0.65)),
            shadowColor: "#1e1635",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.12,
            shadowRadius: 4,
          }}
        >
          <Animated.View
            style={[
              { width: dotSize, height: dotSize, borderRadius: dotSize / 2, backgroundColor: "#7c3aed" },
              dot1Style,
            ]}
          />
          <Animated.View
            style={[
              { width: dotSize, height: dotSize, borderRadius: dotSize / 2, backgroundColor: "#a855f7" },
              dot2Style,
            ]}
          />
          <Animated.View
            style={[
              { width: dotSize, height: dotSize, borderRadius: dotSize / 2, backgroundColor: "#2dd4bf" },
              dot3Style,
            ]}
          />
        </View>
      ) : null}

      {/* Joyful celebration / pet sparkle burst */}
      {joyMode !== "none" ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            alignItems: "center",
          }}
        >
          <Animated.View style={[{ position: "absolute" }, sparkleLeftStyle]}>
            <Text style={{ fontSize: sparkleFontSize * 0.85, color: "#f59e0b" }}>✦</Text>
          </Animated.View>
          <Animated.View style={[{ position: "absolute" }, sparkleCenterStyle]}>
            <Text style={{ fontSize: sparkleFontSize, color: joyMode === "poke" ? "#f43f5e" : "#8b5cf6" }}>
              {joyMode === "poke" ? "♥" : "✨"}
            </Text>
          </Animated.View>
          <Animated.View style={[{ position: "absolute" }, sparkleRightStyle]}>
            <Text style={{ fontSize: sparkleFontSize * 0.85, color: "#ec4899" }}>✦</Text>
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
});
