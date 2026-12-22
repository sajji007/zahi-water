import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { Contacts } from '@capacitor-community/contacts';
import { Preferences } from '@capacitor/preferences';
const ZahiWidget = registerPlugin('ZahiWidget');
window.__zahiCap = { Capacitor, App, Filesystem, Directory, Encoding, Share, BiometricAuth, Contacts, Preferences, ZahiWidget };
