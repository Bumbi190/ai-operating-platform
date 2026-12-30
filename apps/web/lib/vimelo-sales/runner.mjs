#!/usr/bin/env node
import { makeFixturePreview, renderFixtureReview } from './fixture.mjs'
const result = makeFixturePreview()
process.stdout.write(process.argv.includes('--json') ? JSON.stringify(result,null,2)+'\n' : renderFixtureReview(result)+'\n')
