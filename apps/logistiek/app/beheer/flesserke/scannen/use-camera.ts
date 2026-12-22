'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cameraSaw, type CameraMemory } from '@/lib/flesserke-scan-entry';
import { chooseScanEngine, nativeScanFormats, zxingFormats } from '@/lib/flesserke-scanner';

export type CameraState = 'off' | 'starting' | 'on' | 'denied' | 'missing' | 'failed';

type DetectedBarcode = { rawValue: string };
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

function barcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/** Wat `BarcodeDetector` hier leest, of `null` zonder (bruikbare) `BarcodeDetector`. */
async function nativeFormats(): Promise<string[] | null> {
  const Detector = barcodeDetector();
  if (!Detector) return null;
  try {
    return Detector.getSupportedFormats ? await Detector.getSupportedFormats() : null;
  } catch {
    return null;
  }
}

/** Een lopende lezer: stop houdt de lus tegen, niet de camera. */
type ScanLoop = { stop: () => void };

/**
 * De camera van de scanner (M2).
 *
 * Leest de browser zelf streepjes (`BarcodeDetector`, Chrome op Android), dan
 * doet die het; anders (Safari op een iPhone) leest `@zxing/browser` hetzelfde
 * camerabeeld (D9). zxing wordt pas geladen wanneer iemand zonder
 * `BarcodeDetector` de camera aanzet, zodat een Android-gsm en de rest van de
 * site het nooit downloaden.
 *
 * Sinds M31 blijft de camera lopen na een scan: wie twintig blikjes scant, houdt
 * ze er een voor een voor. Dezelfde code telt pas opnieuw wanneer ze even uit
 * beeld was (`cameraSaw`), anders werd één blik er tien.
 */
export function useBarcodeCamera(onCode: (code: string) => void) {
  const [camera, setCamera] = useState<CameraState>('off');
  const [supported, setSupported] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const scanLoop = useRef<ScanLoop | null>(null);
  const memory = useRef<CameraMemory>({});
  const onCodeRef = useRef(onCode);
  // Elke start en elke stop telt op: een start die nog op de camera of op zxing
  // wacht en intussen gestopt werd, ruimt zichzelf op in plaats van verder te gaan.
  const session = useRef(0);

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    // Pas na het laden: de server weet niet welke browser er kijkt.
    // Elke browser met een camera-API: zonder `BarcodeDetector` leest zxing.
    setSupported(Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);

  const stop = useCallback(() => {
    session.current += 1;
    scanLoop.current?.stop();
    scanLoop.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCamera((state) => (state === 'on' || state === 'starting' ? 'off' : state));
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('failed');
      return;
    }
    const id = ++session.current;
    const current = () => session.current === id;
    memory.current = {};
    setCamera('starting');
    let media: MediaStream | null = null;
    try {
      const formats = await nativeFormats();
      const engine = chooseScanEngine(formats, true);
      // zxing laden terwijl de browser om toegang tot de camera vraagt.
      const zxing = engine === 'zxing' ? import('@zxing/browser') : null;
      zxing?.catch(() => undefined);
      media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (!current()) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      setCamera('on');
      // Het videoveld staat er al sinds `starting`.
      const element = video.current;
      if (!element) return;
      element.srcObject = media;
      await element.play();
      if (!current()) return;

      const found = (raw: string) => {
        if (!current()) return;
        const seen = cameraSaw(memory.current, raw, performance.now());
        memory.current = seen.memory;
        if (!seen.accept) return;
        // Een korte tik in de hand: je hoeft niet naar het scherm te kijken.
        navigator.vibrate?.(40);
        onCodeRef.current(raw);
      };

      const Detector = barcodeDetector();
      if (engine === 'native' && Detector) {
        const detector = new Detector({ formats: nativeScanFormats(formats) });
        let timer = 0;
        let stopped = false;
        scanLoop.current = {
          stop: () => {
            stopped = true;
            window.clearTimeout(timer);
          },
        };
        const tick = async () => {
          if (stopped) return;
          try {
            const hits = await detector.detect(element);
            if (hits[0]?.rawValue) found(hits[0].rawValue);
          } catch {
            // Een frame dat nog niet klaar is; de volgende probeert opnieuw.
          }
          if (!stopped) timer = window.setTimeout(tick, 250);
        };
        void tick();
        return;
      }

      if (!zxing) throw new Error('Geen lezer voor de camera');
      const { BrowserMultiFormatReader, BarcodeFormat } = await zxing;
      if (!current()) return;
      const reader = new BrowserMultiFormatReader(undefined, {
        delayBetweenScanAttempts: 200,
        delayBetweenScanSuccess: 250,
      });
      reader.possibleFormats = zxingFormats(BarcodeFormat);
      // `scan` leest het beeld dat al speelt; de camera blijft van ons, zodat
      // stoppen en opruimen hetzelfde gaan als bij `BarcodeDetector`.
      scanLoop.current = reader.scan(
        element,
        (result) => {
          if (result) found(result.getText());
        },
        (error) => {
          // Enkel een onverwachte fout stopt de lus van zxing zelf.
          if (error && current()) {
            stop();
            setCamera('failed');
          }
        }
      );
    } catch (error) {
      if (!current()) return;
      media?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      scanLoop.current = null;
      const name = error instanceof DOMException ? error.name : '';
      setCamera(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'failed');
    }
  }, [stop]);

  return { camera, supported, video, start, stop };
}
