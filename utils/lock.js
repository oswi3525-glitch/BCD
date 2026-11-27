// utils/lock.js - Hàng đợi promise: mọi tác vụ tốn RAM chạy tuần tự, không song song
export function createQueue() {
  let tail = Promise.resolve();
  let active = 0;

  function run(task) {
    const job = tail.then(async () => {
      active++;
      try {
        return await task();
      } finally {
        active--;
      }
    });
    // Lỗi của job trước không được làm đứt chuỗi hàng đợi
    tail = job.catch(() => undefined);
    return job;
  }

  return {
    run,
    get busy() {
      return active > 0;
    },
    get pending() {
      return active;
    },
  };
}
