#include "ImuSource.h"

#if defined(IMU_BNO085) && defined(IMU_MPU6050)
#error "IMU_BNO085 和 IMU_MPU6050 只能選一個（看 platformio.ini 的 env）"
#elif defined(IMU_BNO085)
#include "Bno085Source.h"
ImuSource& createImuSource() {
  static Bno085Source source;
  return source;
}
#elif defined(IMU_MPU6050)
#include "Mpu6050Source.h"
ImuSource& createImuSource() {
  static Mpu6050Source source;
  return source;
}
#else
#error "請用 -DIMU_BNO085 或 -DIMU_MPU6050 選擇 IMU（platformio.ini 的 env 已經設好）"
#endif
