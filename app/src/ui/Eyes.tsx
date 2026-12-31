import { memo, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Animated, Easing, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';

import type { Shot } from './eyes/director';
import { Area, Item, place, Pose } from './eyes/pose';
import { Box, shapeBoxes, toneColor } from './eyes/shapes';

export const BACKGROUND = '#050507';
const MOVE_MS = 600;

function boxStyle({ x, y, w, h, radii, rotate, border, opacity }: Box, color: string) {
  return {
    position: 'absolute' as const,
    left: x,
    top: y,
    width: w,
    height: h,
    borderTopLeftRadius: radii[0],
    borderTopRightRadius: radii[1],
    borderBottomRightRadius: radii[2],
    borderBottomLeftRadius: radii[3],
    backgroundColor: border ? 'transparent' : color,
    borderColor: color,
    borderWidth: border,
    opacity,
    transform: [{ rotate: `${rotate}deg` }],
  };
}

type Progress = Animated.Value;

const tween = (progress: Progress, from: number, to: number) =>
  progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
const turn = (progress: Progress, from: number, to: number) =>
  progress.interpolate({ inputRange: [0, 1], outputRange: [`${from}deg`, `${to}deg`] });

type DrawnProps = { item: Item; from: Item; progress: Progress; width: number; height: number };

/** Eyelids are in the background color, over the eye. */
function Block({ item, from, progress, width, height, color }: DrawnProps & { color: string }) {
  const radius = item.radius * Math.min(width, height);
  const radiusBottom = item.radiusBottom * Math.min(width, height);
  const top = item.lidTop > 0 || from.lidTop > 0;
  const bottom = item.lidBottom > 0 || from.lidBottom > 0;
  const arch = width * 1.5;
  return (
    <View style={styles.clip}>
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: color,
            borderTopLeftRadius: radius,
            borderTopRightRadius: radius,
            borderBottomLeftRadius: radiusBottom,
            borderBottomRightRadius: radiusBottom,
          },
        ]}
      />
      {top && (
        <Animated.View
          style={[
            styles.lid,
            {
              left: -width / 2,
              width: width * 2,
              height: height * 2,
              top: item.lidTop * height - height * 2,
              transformOrigin: 'bottom',
              transform: [
                { translateY: tween(progress, (from.lidTop - item.lidTop) * height, 0) },
                { rotate: turn(progress, from.angleTop, item.angleTop) },
              ],
            },
          ]}
        />
      )}
      {bottom && (
        <Animated.View
          style={[
            styles.lid,
            {
              left: item.arched ? (width - arch) / 2 : -width / 2,
              width: item.arched ? arch : width * 2,
              height: item.arched ? arch : height * 2,
              borderRadius: item.arched ? arch / 2 : 0,
              top: (1 - item.lidBottom) * height,
              transformOrigin: 'top',
              transform: [
                { translateY: tween(progress, (item.lidBottom - from.lidBottom) * height, 0) },
                { rotate: turn(progress, from.angleBottom, item.angleBottom) },
              ],
            },
          ]}
        />
      )}
    </View>
  );
}

function Drawn({
  item,
  previous,
  progress,
  area,
  color,
}: {
  item: Item;
  previous: Item | undefined;
  progress: Progress;
  area: Area;
  color: string;
}) {
  // A new part fades in where it belongs.
  const from = previous ?? { ...item, opacity: 0 };
  const to = place(item, area);
  const start = place(from, area);
  const paint = toneColor(item.tone, color);
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: to.cx - to.width / 2,
        top: to.cy - to.height / 2,
        width: to.width,
        height: to.height,
        opacity: tween(progress, from.opacity, item.opacity),
        transform: [
          { translateX: tween(progress, start.cx - to.cx, 0) },
          { translateY: tween(progress, start.cy - to.cy, 0) },
          { rotate: turn(progress, from.shape === item.shape ? from.tilt : item.tilt, item.tilt) },
          { scaleX: tween(progress, start.width / to.width, 1) },
          { scaleY: tween(progress, start.height / to.height, 1) },
        ],
      }}>
      {item.shape === 'block' && (
        <Block
          item={item}
          from={from}
          progress={progress}
          width={to.width}
          height={to.height}
          color={paint}
        />
      )}
      {item.shape === 'text' && (
        <Text
          allowFontScaling={false}
          style={[
            styles.text,
            { color: paint, fontSize: to.height * 0.85, lineHeight: to.height },
          ]}>
          {item.text}
        </Text>
      )}
      {shapeBoxes(item.shape, to.width, to.height).map((box, i) => (
        <View key={i} style={boxStyle(box, paint)} />
      ))}
    </Animated.View>
  );
}

/** Moves from the previous pose to the one of the shot on the native thread. */
export const Eyes = memo(function Eyes({ shot, color }: { shot: Shot; color: string }) {
  const [area, setArea] = useState<Area | null>(null);
  const [shown, setShown] = useState<{ shot: Shot; from: Pose }>({ shot, from: shot.pose });
  if (shown.shot !== shot) setShown({ shot, from: shown.shot.pose });
  const progress = useMemo(() => ({ shot, value: new Animated.Value(0) }), [shot]).value;

  useLayoutEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: shot.linear ? shot.ms : Math.min(shot.ms, MOVE_MS),
      easing: shot.linear ? Easing.linear : Easing.inOut(Easing.quad),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, shot]);

  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setArea({ width: layout.width, height: layout.height });

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {area &&
        area.width > 0 &&
        area.height > 0 &&
        shot.pose.map((item) => (
          <Drawn
            key={item.id}
            item={item}
            previous={shown.from.find((other) => other.id === item.id)}
            progress={progress}
            area={area}
            color={color}
          />
        ))}
    </View>
  );
});

const GLOW = [
  { inset: 0, width: 24, opacity: 0.12 },
  { inset: 0, width: 13, opacity: 0.28 },
  { inset: 0, width: 5, opacity: 1 },
];

export function Border({ kind, color }: { kind: Shot['border']; color: string }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (kind !== 'strong') return;
    const step = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: 600, useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([step(0.55), step(1)]));
    animation.start();
    return () => {
      animation.stop();
      opacity.setValue(1);
    };
  }, [kind, opacity]);

  if (!kind) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none">
      {kind === 'strong' ? (
        GLOW.map((layer) => (
          <View
            key={layer.width}
            style={[
              styles.border,
              { borderColor: color, borderWidth: layer.width, opacity: layer.opacity },
            ]}
          />
        ))
      ) : (
        <View style={[styles.border, { borderColor: color, borderWidth: 2, opacity: 0.7 }]} />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { flex: 1, overflow: 'hidden' },
  lid: { position: 'absolute', backgroundColor: BACKGROUND },
  text: { fontWeight: 'bold', textAlign: 'center', includeFontPadding: false },
  border: { ...StyleSheet.absoluteFill, borderRadius: 28 },
});
