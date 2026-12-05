//! What [`Speaker`] does: the emulated or real output device that moves the clock.

use super::*;

impl Speaker {
    pub(super) fn start(consumer: Consumer, clock: Arc<Clock>, feed: Arc<Feed>, device: bool) -> Speaker {
        let stop = Arc::new(AtomicBool::new(false));
        let active = Arc::new(AtomicBool::new(false));
        let refilling = Arc::new(AtomicBool::new(true));
        let underruns = Arc::new(AtomicU64::new(0));
        let buffers = Arc::new(AtomicU64::new(0));
        let period = Duration::from_secs_f64(BUFFER_FRAMES as f64 / f64::from(ENGINE_HZ));

        let base_underruns = clock.underruns();
        let base_played = clock.played_frames();

        #[cfg(feature = "device")]
        if device {
            // The device callback sets the latency itself. `refilling` cannot
            // gate its underruns, so `underruns()` here includes the short
            // pops of a seek refill.
            let sink = DeviceSink::open(consumer, Arc::clone(&clock), Arc::clone(&active));
            return Speaker {
                stop,
                active,
                refilling,
                underruns,
                buffers,
                thread: None,
                device: Some(sink),
                clock,
                base_underruns,
                base_played,
            };
        }
        #[cfg(not(feature = "device"))]
        let _ = device;

        // What the callback has handed over has not been heard yet. A real
        // device reports its own; here it is exactly one buffer.
        clock.set_latency(BUFFER_FRAMES as u64);

        let thread = {
            let clock = Arc::clone(&clock);
            let (stop, active, refilling, underruns, buffers) = (
                Arc::clone(&stop),
                Arc::clone(&active),
                Arc::clone(&refilling),
                Arc::clone(&underruns),
                Arc::clone(&buffers),
            );
            std::thread::spawn(move || {
                let mut buffer = vec![0.0f32; BUFFER_FRAMES * CHANNELS];
                let mut due = Instant::now();
                while !stop.load(Ordering::Relaxed) {
                    due += period;
                    let now = Instant::now();
                    if now < due {
                        std::thread::sleep(due - now);
                    } else {
                        // Overslept: start counting again from here rather than
                        // trying to make the time up in a burst of pops, which
                        // would move the clock faster than the world.
                        due = now;
                    }
                    // Match the real output callback: a paused or refilling
                    // device still acknowledges a requested seek flush, but
                    // does not expose samples or advance the playback clock.
                    consumer.take_flush();
                    if !active.load(Ordering::SeqCst) {
                        clock.advance(0);
                        continue;
                    }
                    let taken = consumer.pop(&mut buffer);
                    clock.advance(taken as u64);
                    buffers.fetch_add(1, Ordering::Relaxed);
                    if taken < BUFFER_FRAMES {
                        // Three things make a short pop, and only one of them
                        // is a fault. A ring emptied on purpose by a seek is
                        // reported as a startup delay instead; a ring run dry
                        // because the timeline finished is the end, and a
                        // project is almost never a whole number of buffers
                        // long. What is left is the mix failing to keep up,
                        // which is the click somebody hears.
                        let ending = feed.ended() && consumer.filled() == 0;
                        if !ending && !refilling.load(Ordering::Relaxed) {
                            let missing = (BUFFER_FRAMES - taken) as u64;
                            clock.starve(missing);
                            underruns.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                }
            })
        };
        Speaker {
            stop,
            active,
            refilling,
            underruns,
            buffers,
            thread: Some(thread),
            #[cfg(feature = "device")]
            device: None,
            clock,
            base_underruns,
            base_played,
        }
    }

    pub(super) fn underruns(&self) -> u64 {
        #[cfg(feature = "device")]
        if self.device.is_some() {
            return self.clock.underruns() - self.base_underruns;
        }
        self.underruns.load(Ordering::Relaxed)
    }

    pub(super) fn buffers(&self) -> u64 {
        #[cfg(feature = "device")]
        if self.device.is_some() {
            return (self.clock.played_frames() - self.base_played) / BUFFER_FRAMES as u64;
        }
        self.buffers.load(Ordering::Relaxed)
    }

    pub(super) fn sync(&self, transport: &Transport) {
        let open = self.active.load(Ordering::SeqCst);
        self.active.store(
            transport.is_playing()
                && (transport.audio_ready() || (open && !transport.audio_drained())),
            Ordering::SeqCst,
        );
    }

    pub(super) fn sync_after_tick(&self, transport: &Transport, tick: &Tick) {
        if matches!(tick, Tick::Ended) {
            self.mute();
        } else {
            self.sync(transport);
        }
    }

    pub(super) fn mute(&self) {
        self.active.store(false, Ordering::SeqCst);
    }
}

impl Drop for Speaker {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}
