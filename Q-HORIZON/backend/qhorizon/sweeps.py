from __future__ import annotations

import logging
import time
from threading import Event

from sqlalchemy import select, update
from sqlalchemy.exc import OperationalError, TimeoutError

from .db import Experiment, sessions
from .research import run_sweep

LOG = logging.getLogger(__name__)


def update_job(job_id: str, **fields):
    with sessions().begin() as session:
        session.execute(update(Experiment).where(Experiment.id == job_id).values(**fields))


def claim_job():
    with sessions().begin() as session:
        job = session.scalar(
            select(Experiment).where(Experiment.status == "queued")
            .order_by(Experiment.created_at).limit(1).with_for_update(skip_locked=True)
        )
        if job:
            job.status = "running"
            return job.id, job.config
    return None


def work(stopped: Event, changed: Event):
    while not stopped.is_set():
        try:
            job = claim_job()
            if job is None:
                changed.wait(0.5)
                changed.clear()
                continue
            job_id, config = job
            last_refresh = 0.0

            def progress(value: float):
                nonlocal last_refresh
                now = time.monotonic()
                if now - last_refresh > 0.15:
                    last_refresh = now
                    try:
                        update_job(job_id, progress=min(value, 0.99))
                    except (OperationalError, TimeoutError):
                        LOG.warning("Could not persist progress for experiment %s", job_id, exc_info=True)

            try:
                result = run_sweep(**config, progress=progress)
            except ValueError as exc:
                outcome = {"status": "failed", "error": str(exc)}
            except Exception:
                LOG.exception("Experiment %s failed", job_id)
                outcome = {"status": "failed", "error": "Simulation failed unexpectedly"}
            else:
                outcome = {"status": "complete", "result": result, "progress": 1}

            while True:
                try:
                    update_job(job_id, **outcome)
                    break
                except (OperationalError, TimeoutError):
                    LOG.warning("Could not persist result for experiment %s", job_id, exc_info=True)
                    if stopped.wait(2.0):
                        return
        except Exception:
            LOG.exception("Experiment worker could not access its queue")
            stopped.wait(2.0)
