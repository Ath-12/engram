# Handover

## Date

2026-12-04

## Done this session

- Initialized Git on `main` and configured `origin` for `Ath-12/engram`.
- Added the project instructions, README, MIT license, ignore rules, and environment variable example.
- Added the PR template, evidence log and first entry, session handover, and decisions log.

## Current state

The repository contains the initial scaffold. Application implementation starts in a later task. The project has no package manifest or test and lint scripts yet.

## Decisions

- Use `main` for the initial setup push. Route all subsequent changes through pull requests.
- Use separate environment variables for the app's pooled database connection and the migration-only direct connection.

## Open questions and risks

- The P1 prompt text was outside this setup session. Use the playbook when picking up the next task.

## Next task

Run playbook prompt **P1**.

## Warnings

- Keep credentials in local environment variables.
- Keep model files and caches on E: under `MODEL_CACHE_DIR`.
