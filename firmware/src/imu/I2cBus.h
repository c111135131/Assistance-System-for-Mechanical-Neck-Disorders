// 共用的 I2C 匯流排（SDA = D4 / GPIO6，SCL = D5 / GPIO7）。
#pragma once

#include <stdint.h>

// 只會真的初始化一次；重複呼叫沒關係。
void i2cBusBegin();

// 對某個位址送空的寫入，看有沒有 ACK。
bool i2cProbe(uint8_t address);
