// Arduino Pet — Маленький электронный питомец
// Плата: Arduino UNO R3
// Контакты согласованы с electrical.ts / pinMap

#include <Wire.h>
#include <EEPROM.h>

// Declared before the first function so the Arduino auto-generated prototypes
// that reference Note compile.
struct Note { uint16_t freq; uint16_t dur; };

// ---------- Минимальный драйвер LCD1602A через I2C (PCF8574) ----------
class LcdI2C {
  uint8_t _addr;
  uint8_t backlight;
  bool _found;
public:
  LcdI2C(uint8_t a): _addr(a), backlight(0x08), _found(false) {}
  uint8_t address() const { return _addr; }
  bool found() const { return _found; }
  void init() {
    Wire.begin();
#ifdef WIRE_HAS_TIMEOUT
    Wire.setWireTimeout(25000, true);
#elif defined(ARDUINO_ARCH_AVR)
    // Arduino AVR core 1.8.8 has the API but does not define the macro.
    Wire.setWireTimeout(25000, true);
#endif
    delay(50);
    // Some PCF8574 backpacks are strapped to 0x3F instead of 0x27.
    Wire.beginTransmission(_addr);
    _found = (Wire.endTransmission() == 0);
    if (!_found) {
      Wire.beginTransmission(0x3F);
      if (Wire.endTransmission() == 0) {
        _addr = 0x3F;
        _found = true;
      }
    }
    write4(0x03); delay(5);
    write4(0x03); delay(5);
    write4(0x03); delay(1);
    write4(0x02); delay(1);
    cmd(0x28); cmd(0x0C); cmd(0x06); clear();
  }
  void backlightOn() { backlight = 0x08; }
  void clear() { cmd(0x01); delay(2); }
  void setCursor(uint8_t col, uint8_t row) {
    uint8_t base = (row == 0) ? 0x80 : 0xC0;
    cmd(base + col);
  }
  void print(const char* s) { while (*s) data(*s++); }
  void print(int n) { char buf[12]; itoa(n, buf, 10); print(buf); }
  void print(char c) { data(c); }
private:
  void pulse(uint8_t val) {
    Wire.beginTransmission(_addr);
    Wire.write(val | 0x04 | backlight);
    Wire.endTransmission();
    delayMicroseconds(1);
    Wire.beginTransmission(_addr);
    Wire.write((val & ~0x04) | backlight);
    Wire.endTransmission();
    delayMicroseconds(50);
  }
  void write4(uint8_t nibble) {
    Wire.beginTransmission(_addr);
    Wire.write((nibble << 4) | backlight);
    Wire.endTransmission();
    pulse(nibble << 4);
  }
  void cmd(uint8_t c) {
    write4(c >> 4);
    write4(c & 0x0F);
  }
  void data(uint8_t c) {
    uint8_t hi = c >> 4, lo = c & 0x0F;
    Wire.beginTransmission(_addr);
    Wire.write((hi << 4) | 0x01 | backlight);
    Wire.endTransmission();
    pulse((hi << 4) | 0x01);
    Wire.beginTransmission(_addr);
    Wire.write((lo << 4) | 0x01 | backlight);
    Wire.endTransmission();
    pulse((lo << 4) | 0x01);
  }
};

// ---------- Контакты ----------
const int PIN_LDR = A0;
const int PIN_MIC = A1;
// 8 анодных строк матрицы 1588BS управляются напрямую пинами Arduino.
// Каждая строка включается только на 2 мс из 16 мс (12.5 % duty),
// поэтому на пине зажигается не более 6 светодиодов (лимит лица).
const byte ROW_PINS[8] = { 2, 3, 4, 5, 6, 7, A2, A3 };
const int PIN_HC_DS = 8;
const int PIN_HC_SHCP = 9;
const int PIN_HC_STCP = 10;
const int PIN_BUZZER = 11;
const int PIN_DHT = 12;
const int PIN_TILT = 13;
// LCD I2C: SDA=A4, SCL=A5

LcdI2C lcd(0x27);

// ---------- Характеры ----------
enum Personality { CALM, SHY, CHEERFUL, GRUMPY };
Personality personality = CALM;

// EEPROM layout: 'A' 'P' signature, then the last selected personality,
// then the mute flag. The layout is stable across firmware updates.
const int EEPROM_SIG0 = 0;
const int EEPROM_SIG1 = 1;
const int EEPROM_PERSONALITY_ADDR = 2;
const int EEPROM_MUTE_ADDR = 3;
const byte PERSONALITY_SIG0 = 'A';
const byte PERSONALITY_SIG1 = 'P';

// ---------- Состояния ----------
enum Mood { SLEEP, SCARED, ANGRY, NORMAL, HAPPY, SURPRISE };
Mood mood = NORMAL;
// Wrap-safe reaction timer: active while moodDurationMs > 0 and
// (now - moodStart) < moodDurationMs. 0 means no timed reaction.
unsigned long moodStart = 0;
unsigned long moodDurationMs = 0;

// ---------- Пороги ----------
const int LDR_DARK = 300;
const int LDR_BRIGHT = 450;
const int MIC_DELTA = 120;
const unsigned long MIC_WINDOW = 50;
const unsigned long DEBOUNCE = 50;
const unsigned long DHT_INTERVAL = 2000;
const unsigned long LCD_INTERVAL = 500;

// ---------- Данные ----------
int temperatureC = 0;
int humidityPct = 0;
bool hasTemp = false;
bool isMuted = false;
int dhtFailCount = 0;
int ldrValue = 0;
bool isDark = false;

// microphone peak-to-peak detector
int micMin = 0;
int micMax = 0;
int micLastSpan = 0;
unsigned long micLast = 0;

// tilt
bool tiltState = false;
bool tiltLast = false;
unsigned long tiltDebounce = 0;

// timing
unsigned long lastDht = 0;
unsigned long lastLcd = 0;
unsigned long lastHappy = 0;
volatile byte currentRow = 0;

// ---------- Лица 8x8 (строки, биты столбцов) ----------
// 1 = светодиод включён
const byte FACE_NORMAL[8] = {0b00111100,0b01000010,0b10100101,0b10000001,0b10100101,0b10011001,0b01000010,0b00111100};
const byte FACE_HAPPY[8]  = {0b00111100,0b01000010,0b10100101,0b10000001,0b10111101,0b10011001,0b01000010,0b00111100};
const byte FACE_SCARED[8] = {0b00111100,0b01000010,0b10011001,0b10100101,0b10000001,0b10100101,0b01000010,0b00111100};
const byte FACE_ANGRY[8]  = {0b00111100,0b01000010,0b10011001,0b10100101,0b10000001,0b10011001,0b01000010,0b00111100};
const byte FACE_SLEEP[8]  = {0b00111100,0b01000010,0b10000001,0b10011001,0b10000001,0b10000001,0b01000010,0b00111100};
const byte FACE_SURPRISE[8]= {0b00111100,0b01000010,0b10100101,0b10000001,0b10011001,0b10100101,0b01000010,0b00111100};
// Animation frames. Every frame keeps <= 6 LEDs per row and <= 28 in total.
const byte FACE_BLINK[8]  = {0b00111100,0b01000010,0b10000001,0b10111101,0b10000001,0b10111101,0b01000010,0b00111100};
const byte FACE_SLEEP_ALT[8] = {0b00111100,0b01000011,0b10000001,0b10011001,0b10000001,0b10000001,0b01000010,0b00111100};
const byte FACE_HAPPY_ALT[8] = {0b00111100,0b01000010,0b10100101,0b10000001,0b10111101,0b10000001,0b01111110,0b00000000};

const byte* volatile currentFace = FACE_NORMAL;

// Publish a face pointer atomically: the Timer1 ISR reads it every 2 ms.
void setCurrentFace(const byte* face) {
  if (face == currentFace) return;
  noInterrupts();
  currentFace = face;
  interrupts();
}

// ---------- HC595 ----------
void shiftOutByte(byte data) {
  digitalWrite(PIN_HC_STCP, LOW);
  shiftOut(PIN_HC_DS, PIN_HC_SHCP, MSBFIRST, data);
  digitalWrite(PIN_HC_STCP, HIGH);
}

// ---------- DHT11 read ----------
// Critical 40-bit phase (~4 ms): pause only the matrix compare interrupt so
// Timer0/micros() keep running, force the active row off, then always restore
// the interrupt and clear a compare flag that may have latched meanwhile.
bool readDhtBits(byte data[5]) {
  TIMSK1 &= ~(1 << OCIE1A);
  digitalWrite(ROW_PINS[currentRow], LOW);
  bool ok = true;
  for (int i = 0; i < 40 && ok; i++) {
    unsigned long t = micros();
    while (digitalRead(PIN_DHT) == LOW) {
      if (micros() - t > 100) { ok = false; break; }
    }
    if (!ok) break;
    unsigned long highStart = micros();
    while (digitalRead(PIN_DHT) == HIGH) {
      if (micros() - highStart > 100) break;
    }
    unsigned long highLen = micros() - highStart;
    byte bit = (highLen > 40) ? 1 : 0;
    data[i / 8] = (data[i / 8] << 1) | bit;
  }
  TIFR1 = (1 << OCF1A);
  TIMSK1 |= (1 << OCIE1A);
  return ok;
}

bool readDHT11(int &temp, int &hum) {
  byte data[5] = {0};
  pinMode(PIN_DHT, OUTPUT);
  digitalWrite(PIN_DHT, LOW);
  delay(18);  // matrix keeps scanning during the start pulse
  digitalWrite(PIN_DHT, HIGH);
  delayMicroseconds(40);
  pinMode(PIN_DHT, INPUT_PULLUP);

  // wait for response (short, interrupts stay enabled)
  unsigned long t = micros();
  while (digitalRead(PIN_DHT) == HIGH) if (micros() - t > 100) return false;
  t = micros();
  while (digitalRead(PIN_DHT) == LOW) if (micros() - t > 100) return false;
  t = micros();
  while (digitalRead(PIN_DHT) == HIGH) if (micros() - t > 100) return false;

  if (!readDhtBits(data)) return false;
  byte sum = data[0] + data[1] + data[2] + data[3];
  if (sum != data[4]) return false;
  // DHT11 humidity is an integer percentage; anything else is a bad frame.
  if (data[0] > 100) return false;
  temp = data[2];
  hum = data[0];
  return true;
}

// ---------- Buzzer ----------
void beep(int freq, int dur) {
  if (isMuted) return;
  tone(PIN_BUZZER, freq, dur);
}

// ---------- Non-blocking melody sequencer ----------
const Note MELODY_HELLO[]    = { { 1047, 80 }, { 1319, 80 }, { 1568, 120 } };
const Note MELODY_HAPPY[]    = { { 1047, 70 }, { 1319, 70 }, { 1568, 90 } };
const Note MELODY_SURPRISE[] = { { 1319, 70 }, { 1760, 70 } };
const Note MELODY_SCARED[]   = { { 1200, 90 }, { 900, 90 } };
const Note MELODY_ANGRY[]    = { { 400, 110 }, { 300, 110 } };

const Note* melody = 0;
uint8_t melodyLen = 0;
uint8_t melodyPos = 0;
unsigned long melodyNext = 0;

void playMelody(const Note* notes, uint8_t len) {
  if (isMuted) return;
  melody = notes;
  melodyLen = len;
  melodyPos = 0;
  melodyNext = millis();
}

void updateMelody(unsigned long now) {
  if (melodyLen == 0) return;
  if ((long)(now - melodyNext) < 0) return;
  if (melodyPos >= melodyLen) {
    melodyLen = 0;
    melody = 0;
    return;
  }
  const Note& n = melody[melodyPos++];
  beep(n.freq, n.dur);
  melodyNext = now + n.dur + 20; // short gap so repeated notes stay separate
}

// ---------- Mood management ----------
void setMood(Mood m, unsigned long duration) {
  mood = m;
  moodStart = millis();
  moodDurationMs = duration;
  const byte* face;
  switch (m) {
    case SLEEP: face = FACE_SLEEP; break;
    case SCARED: face = FACE_SCARED; break;
    case ANGRY: face = FACE_ANGRY; break;
    case HAPPY: face = FACE_HAPPY; break;
    case SURPRISE: face = FACE_SURPRISE; break;
    default: face = FACE_NORMAL; break;
  }
  setCurrentFace(face);
  if (m == SURPRISE) playMelody(MELODY_SURPRISE, 2);
  else if (m == HAPPY) playMelody(MELODY_HAPPY, 3);
  else if (m == SCARED) playMelody(MELODY_SCARED, 2);
  else if (m == ANGRY) playMelody(MELODY_ANGRY, 2);
}

unsigned long moodDuration(Mood m) {
  if (m == SURPRISE) {
    switch (personality) {
      case SHY: return 1200;
      case GRUMPY: return 800;
      default: return 900;
    }
  }
  switch (personality) {
    case CALM: return (m == SCARED) ? 800 : (m == ANGRY) ? 1000 : 0;
    case SHY: return (m == SCARED) ? 1500 : (m == ANGRY) ? 1200 : 0;
    case CHEERFUL: return (m == SCARED) ? 500 : (m == ANGRY) ? 700 : 0;
    case GRUMPY: return (m == SCARED) ? 1000 : (m == ANGRY) ? 2000 : 0;
  }
  return 1000;
}

// ---------- Sensors ----------
void updateLdr() {
  ldrValue = analogRead(PIN_LDR);
  if (!isDark && ldrValue < LDR_DARK) isDark = true;
  else if (isDark && ldrValue > LDR_BRIGHT) isDark = false;
}

bool updateMic() {
  int v = analogRead(PIN_MIC);
  if (v < micMin) micMin = v;
  if (v > micMax) micMax = v;
  unsigned long now = millis();
  if (now - micLast < MIC_WINDOW) return false;
  int span = micMax - micMin;
  micLastSpan = span;
  micMin = v;
  micMax = v;
  micLast = now;
  return span > MIC_DELTA;
}

bool updateTilt() {
  bool raw = (digitalRead(PIN_TILT) == LOW); // pressed to ground
  unsigned long now = millis();
  if (raw != tiltLast) tiltDebounce = now;
  tiltLast = raw;
  if (now - tiltDebounce > DEBOUNCE) {
    if (raw != tiltState) {
      tiltState = raw;
      return tiltState; // true on new tilt event
    }
  }
  return false;
}

// ---------- Matrix multiplex (direct anode rows + HC595 cathode columns) ----------
void refreshMatrix() {
  // 1) switch the active row off before touching index/data.
  digitalWrite(ROW_PINS[currentRow], LOW);
  // 2) advance the row index.
  currentRow = (currentRow + 1) & 7;
  // 3) column data: Common Anode -> cathode LOW = on, so invert the face bitmap.
  shiftOutByte((byte)~currentFace[currentRow]);
  // 4) enable exactly one row after the columns are stable.
  digitalWrite(ROW_PINS[currentRow], HIGH);
}

// Timer1 compare match runs the multiplex at a fixed 2 ms row slot.
ISR(TIMER1_COMPA_vect) {
  refreshMatrix();
}

// ---------- Names ----------
const char* personalityName(Personality p) {
  switch (p) {
    case SHY: return "SHY";
    case CHEERFUL: return "CHEERFUL";
    case GRUMPY: return "GRUMPY";
    default: return "CALM";
  }
}

const char* moodName(Mood m) {
  switch (m) {
    case SLEEP: return "SLEEP";
    case SCARED: return "SCARED";
    case ANGRY: return "ANGRY";
    case HAPPY: return "HAPPY";
    case SURPRISE: return "SURPRISE";
    default: return "NORMAL";
  }
}

// LCD label: at most 6 characters so "Mood: <label>[M]" always fits in 16.
const char* moodLabel(Mood m) {
  switch (m) {
    case SLEEP: return "SLEEP";
    case SCARED: return "SCARED";
    case ANGRY: return "ANGRY";
    case HAPPY: return "HAPPY";
    case SURPRISE: return "SURPRI";
    default: return "NORMAL";
  }
}

// ---------- Face animation (non-blocking) ----------
// NORMAL blinks briefly every 4 s; SLEEP and HAPPY alternate two frames.
const unsigned long BLINK_PERIOD = 4000;
const unsigned long BLINK_HOLD = 160;
const unsigned long SLEEP_FRAME_MS = 1000;
const unsigned long HAPPY_FRAME_MS = 300;

unsigned long lastBlink = 0;
bool blinking = false;
unsigned long lastFaceSwap = 0;
bool faceAlt = false;

void updateFaceAnimation(unsigned long now) {
  if (mood == NORMAL) {
    if (blinking) {
      if (now - lastBlink >= BLINK_HOLD) {
        blinking = false;
        lastBlink = now;
        setCurrentFace(FACE_NORMAL);
      }
    } else if (now - lastBlink >= BLINK_PERIOD) {
      blinking = true;
      lastBlink = now;
      setCurrentFace(FACE_BLINK);
    }
    return;
  }
  blinking = false;
  unsigned long period = (mood == SLEEP) ? SLEEP_FRAME_MS
                       : (mood == HAPPY) ? HAPPY_FRAME_MS : 0;
  if (period == 0) return;
  if (now - lastFaceSwap < period) return;
  lastFaceSwap = now;
  faceAlt = !faceAlt;
  if (mood == SLEEP) setCurrentFace(faceAlt ? FACE_SLEEP_ALT : FACE_SLEEP);
  else setCurrentFace(faceAlt ? FACE_HAPPY_ALT : FACE_HAPPY);
}

// ---------- LCD ----------
// Redraw only when a visible value changed; the first call always draws.
bool lcdValid = false;
int lcdTemp = 0;
int lcdHum = 0;
bool lcdHasTemp = false;
bool lcdMuted = false;
Mood lcdMood = NORMAL;
Personality lcdPersonality = CALM;

void pad16(char* s) {
  size_t n = strlen(s);
  while (n < 16) s[n++] = ' ';
  s[n] = '\0';
}

void updateLcd() {
  if (lcdValid && lcdMood == mood && lcdPersonality == personality &&
      lcdMuted == isMuted && lcdHasTemp == hasTemp &&
      (!hasTemp || (lcdTemp == temperatureC && lcdHum == humidityPct))) {
    return;
  }
  // Fixed 16-character lines keep the LCD free of leftover glyphs.
  char line[17];
  if (hasTemp) snprintf(line, sizeof(line), "%dC %d%% %s", temperatureC, humidityPct, personalityName(personality));
  else snprintf(line, sizeof(line), "--C --%% %s", personalityName(personality));
  pad16(line);
  lcd.setCursor(0, 0);
  lcd.print(line);

  if (isMuted) snprintf(line, sizeof(line), "Mood: %-6s[M]", moodLabel(mood));
  else snprintf(line, sizeof(line), "Mood: %-6s", moodLabel(mood));
  pad16(line);
  lcd.setCursor(0, 1);
  lcd.print(line);

  lcdMood = mood;
  lcdPersonality = personality;
  lcdHasTemp = hasTemp;
  lcdTemp = temperatureC;
  lcdHum = humidityPct;
  lcdMuted = isMuted;
  lcdValid = true;
}

// ---------- Serial commands ----------
void printDiagnostics() {
  Serial.println(F("--- Arduino Pet ---"));
  Serial.print(F("LDR: ")); Serial.print(ldrValue);
  Serial.print(F(" dark=")); Serial.println(isDark ? 1 : 0);
  Serial.print(F("MIC: ")); Serial.print(micLastSpan);
  Serial.print(F(" delta=")); Serial.println(MIC_DELTA);
  Serial.print(F("TILT: ")); Serial.println(digitalRead(PIN_TILT));
  Serial.print(F("DHT11: ")); Serial.print(hasTemp ? 1 : 0);
  Serial.print(F(" temp=")); Serial.print(temperatureC);
  Serial.print(F(" hum=")); Serial.println(humidityPct);
  Serial.print(F("LCD: 0x")); Serial.print(lcd.address(), HEX);
  Serial.print(F(" found=")); Serial.println(lcd.found() ? 1 : 0);
  Serial.print(F("State: ")); Serial.print(personalityName(personality));
  Serial.print(' '); Serial.print(moodName(mood));
  Serial.print(F(" mute=")); Serial.println(isMuted ? 1 : 0);
}

// Single writer for the persisted settings: the signature and both saved
// fields are always written together. A fresh EEPROM reads 0xFF in every byte,
// so writing one field alone would leave the other one blank — and a later
// single-field write would mix a valid field with a blank signature.
void saveSettings() {
  EEPROM.update(EEPROM_SIG0, PERSONALITY_SIG0);
  EEPROM.update(EEPROM_SIG1, PERSONALITY_SIG1);
  EEPROM.update(EEPROM_PERSONALITY_ADDR, (byte)personality);
  EEPROM.update(EEPROM_MUTE_ADDR, isMuted ? 1 : 0);
}

void setMuted(bool muted) {
  isMuted = muted;
  if (isMuted) {
    melodyLen = 0;
    melody = 0;
    noTone(PIN_BUZZER);
  }
  saveSettings();
  Serial.print(F("Mute: ")); Serial.println(isMuted ? F("ON") : F("OFF"));
}

void checkSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    Personality next = personality;
    switch (c) {
      case '1': next = CALM; break;
      case '2': next = SHY; break;
      case '3': next = CHEERFUL; break;
      case '4': next = GRUMPY; break;
      case 'm': case 'M': setMuted(!isMuted); break;
      case 'd': case 'D': printDiagnostics(); break;
      default: continue;
    }
    if (c < '1' || c > '4') continue;
    if (next == personality) {
      Serial.println(F("Personality unchanged"));
      continue;
    }
    personality = next;
    saveSettings();
    Serial.print(F("Personality: ")); Serial.println(personalityName(personality));
  }
}

void setup() {
  Serial.begin(9600);
  // Restore personality and mute. A missing signature means blank or foreign
  // EEPROM (all bytes 0xFF on a fresh chip): initialize it with the signature
  // plus both defaults right away, so no field stays half-written.
  if (EEPROM.read(EEPROM_SIG0) == PERSONALITY_SIG0 &&
      EEPROM.read(EEPROM_SIG1) == PERSONALITY_SIG1) {
    byte saved = EEPROM.read(EEPROM_PERSONALITY_ADDR);
    if (saved <= GRUMPY) personality = (Personality)saved;
    byte savedMute = EEPROM.read(EEPROM_MUTE_ADDR);
    if (savedMute <= 1) isMuted = (savedMute == 1);
  } else {
    saveSettings();
  }
  // Fail-safe first: drive every anode row LOW before making it an output, so
  // no row is ever left floating or briefly HIGH during reset, then configure
  // the outputs.
  for (byte i = 0; i < 8; i++) digitalWrite(ROW_PINS[i], LOW);
  for (byte i = 0; i < 8; i++) pinMode(ROW_PINS[i], OUTPUT);
  // HC595: all columns off (cathodes HIGH) while rows are off.
  pinMode(PIN_HC_DS, OUTPUT);
  pinMode(PIN_HC_SHCP, OUTPUT);
  pinMode(PIN_HC_STCP, OUTPUT);
  digitalWrite(PIN_HC_STCP, LOW);
  shiftOutByte(0xFF);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_TILT, INPUT_PULLUP);

  lcd.init();
  lcd.backlightOn();
  lcd.clear();
  lcd.setCursor(0,0);
  lcd.print("Arduino Pet");
  delay(800);
  lcd.clear();

  int micInitial = analogRead(PIN_MIC);
  micMin = micInitial;
  micMax = micInitial;

  // Timer1 CTC: exactly 2 ms per row (500 Hz slots, 62.5 Hz frame).
  // OC1A/OC1B stay disconnected, so D9/D10 remain GPIO for the HC595.
  TCCR1A = 0;
  TCCR1B = 0;
  TCNT1 = 0;
  OCR1A = 499; // (499 + 1) * 64 / 16 MHz = 2 ms
  TIFR1 = (1 << OCF1A);
  TCCR1B = (1 << WGM12) | (1 << CS11) | (1 << CS10);
  TIMSK1 |= (1 << OCIE1A);
  playMelody(MELODY_HELLO, 3); // non-blocking greeting chirp
}

void loop() {
  checkSerial();
  unsigned long now = millis();

  // sensors
  updateLdr();
  bool loud = updateMic();
  bool tilted = updateTilt();

  // DHT read: drop stale readings after 3 consecutive failures.
  if (now - lastDht >= DHT_INTERVAL) {
    lastDht = now;
    int t, h;
    if (readDHT11(t, h)) {
      temperatureC = t;
      humidityPct = h;
      hasTemp = true;
      dhtFailCount = 0;
    } else {
      dhtFailCount++;
      if (dhtFailCount >= 3) hasTemp = false;
    }
  }

  // Priority: ANGRY (tilt) > SCARED (loud) > SLEEP (dark) > HAPPY/NORMAL.
  // First expire a finished timed reaction or apply the ambient state when no
  // timer is active; SLEEP must not overwrite an active ANGRY/SCARED window.
  if (moodDurationMs > 0 && (now - moodStart >= moodDurationMs)) {
    setMood(isDark ? SLEEP : NORMAL, 0);
  }
  // Darkness overrides idle or HAPPY states immediately, but an active
  // ANGRY/SCARED/SURPRISE window keeps its timer. Returning light wakes the pet
  // with a short SURPRISE reaction instead of snapping straight to NORMAL.
  if (isDark) {
    if (mood != SLEEP && mood != ANGRY && mood != SCARED && mood != SURPRISE) setMood(SLEEP, 0);
  } else if (mood == SLEEP) {
    setMood(SURPRISE, moodDuration(SURPRISE));
  }

  // New events: tilt may interrupt SCARED; loud may update SCARED unless ANGRY
  // is currently active.
  if (tilted) {
    setMood(ANGRY, moodDuration(ANGRY));
  } else if (loud && mood != ANGRY) {
    setMood(SCARED, moodDuration(SCARED));
  }

  // CHEERFUL: one HAPPY pulse every 5 s while calm, awake and idle.
  if (personality == CHEERFUL && !isDark && mood == NORMAL && moodDurationMs == 0
      && now - lastHappy >= 5000) {
    lastHappy = now;
    setMood(HAPPY, 600);
  }

  // Non-blocking animation and melody: both only read millis().
  updateFaceAnimation(now);
  updateMelody(now);

  // LCD
  if (now - lastLcd >= LCD_INTERVAL) {
    lastLcd = now;
    updateLcd();
  }
}
