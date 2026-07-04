// Account lifecycle: registering, fetching and disabling users.
import { userRepository, UserRecord } from "./userRepository";
import { isValidEmail, assertNonEmpty } from "../lib/validation";

export class UserService {
  // Register a brand-new account from an email address.
  createUser(email: string): UserRecord {
    assertNonEmpty("email", email);
    if (!isValidEmail(email)) {
      throw new Error("invalid email");
    }
    return userRepository.save({ email, active: true });
  }

  getUser(id: number): UserRecord | undefined {
    return userRepository.findById(id);
  }

  // Disable an account so it can no longer place orders.
  deactivateUser(id: number): UserRecord {
    const user = userRepository.findById(id);
    if (!user) {
      throw new Error("user not found");
    }
    return userRepository.save({ ...user, active: false });
  }
}

export const userService = new UserService();
