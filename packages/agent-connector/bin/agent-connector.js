#!/usr/bin/env node
'use strict';
require("../src/storage-home.cjs").migrateStorage();

require('../src/cli.js');
