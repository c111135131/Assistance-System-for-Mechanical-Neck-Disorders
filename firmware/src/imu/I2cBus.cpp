#include "I2cBus.h"

#include <Arduino.h>
#include <Wire.h>

#include "config.h"

void i2cBusBegin() {
  static bool started = false;
  if (started) return;
  // Arduino-ESP32 2.0.x 會把 clock stretching 逾時設成硬體上限，BNO085 需要這個
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, I2C_CLOCK_HZ);
  Wire.setTimeOut(I2C_TIMEOUT_MS);
  started = true;
}

bool i2cProbe(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}
